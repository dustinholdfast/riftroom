import type { DeckCard } from './api';
import { cardDef } from '../../src/worker/game';
import { validateList } from '../../src/worker/lineup';
import { checkDeck, markedChampion } from '../../src/validation';
import { support } from '../../src/support';
import catalog from '../../data/cards.json';

type Line = { code: string; name: string; zone: string; quantity: number };
export type Transfer = { version: number; game: string; name: string; lines: Line[] };
const names = (name: string) => name.trim().toLowerCase().replace(/’/g, "'");
const zones: Record<string, string[]> = {
  legend: ['Legend'],
  champion: ['Unit'],
  main: ['Unit', 'Gear', 'Spell'],
  rune: ['Rune'],
  battlefield: ['Battlefield'],
};

export function review(input: Transfer) {
  if (
    input?.version !== 1 ||
    input.game !== 'riftbound' ||
    !Array.isArray(input.lines) ||
    input.lines.length > 200 ||
    typeof input.name !== 'string'
  )
    throw Error('Choose a Riftbound deck with at most 200 cards.');
  const rows = new Map<string, DeckCard>();
  const errors: string[] = [],
    notes: string[] = [];
  let total = 0,
    champions = 0,
    main = 0;
  for (const { code, name, zone, quantity } of input.lines) {
    if (
      typeof code !== 'string' ||
      typeof name !== 'string' ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 99 ||
      (total += quantity) > 200
    )
      throw Error('Check card quantities. Riftground accepts up to 200 cards.');
    let c = cardDef(code.toLowerCase());
    if (!c && name) {
      const matches = catalog.filter((x) => names(x.fullName) === names(name));
      if (matches.length === 1) {
        c = cardDef(matches[0].code);
        notes.push(name + ' uses ' + c?.code + ' in place of ' + code + '.');
      }
    }
    if (
      !c ||
      names(c.fullName || c.name) !== names(name) ||
      !Object.hasOwn(zones, zone) ||
      !zones[zone].includes(c.type)
    ) {
      errors.push('Check ' + (name || code) + ' (' + code + ') in ' + zone + '.');
      continue;
    }
    const row = rows.get(c.code) ?? {
      code: c.code,
      name: c.name,
      fullName: c.fullName,
      imageUrl: c.imageUrl,
      count: 0,
    };
    row.count += quantity;
    if (row.count > 99) errors.push('Too many copies of ' + name + '.');
    if (zone === 'champion') {
      champions++;
      row.preferred = true;
    }
    if (zone === 'main' || zone === 'champion') main += quantity;
    rows.set(c.code, row);
  }
  const cards = [...rows.values()];
  const defs = new Map(cards.map((r) => [r.code, cardDef(r.code)!]));
  const legend = cards.find((r) => defs.get(r.code)?.type === 'Legend');
  const pick = markedChampion(cards, legend && defs.get(legend.code), cardDef);
  if (champions !== 1 || !pick) errors.push('Choose one Champion matching your Legend in Deckbuilder.');
  const issues = checkDeck(cards, defs);
  const ranked = validateList(cards, true);
  if (ranked && !issues.includes(ranked)) issues.push(ranked);
  if (main > 40) notes.push('Deckbuilder expects exactly 40 main cards. Riftground allows more.');
  const coverage: Record<string, number> = {};
  for (const row of cards) {
    const label = support(defs.get(row.code)!);
    coverage[label] = (coverage[label] || 0) + row.count;
  }
  return {
    name: input.name,
    cards,
    legend,
    champion: cards.find((r) => r.code === pick),
    main,
    coverage,
    errors,
    notes,
    issues,
    casual: validateList(cards, false),
  };
}
