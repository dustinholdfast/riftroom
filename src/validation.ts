import tags from '../data/champion-tags.json';

// Standard constructed snapshot, https://playriftbound.com/en-us/rules-hub/ (2026-11-23).
// Champion tags keyed by catalog names, cross-referenced with https://riftcodex.com/docs/.
const legends: Record<string, string> = tags.legends;
const signatures: Record<string, string> = tags.signatures;
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const bans = new Set(
  [
    'Called Shot',
    'Ekko, Recurrent',
    'Draven, Vanquisher',
    'Fight or Flight',
    'Scrapheap',
    'Stealthy Pursuer',
    'Stacked Deck',
    'Riven, Broken Blade',
    "Zhonya's Hourglass",
    'Stellacorn Herder',
    'Nocturne, Horrifying',
    'Rhasa the Sunderer',
    'Brynhir Thundersong',
    'Dazzling Aurora',
    'Baited Hook',
    "The Arena's Greatest",
    "Aspirant's Climb",
    'Dreaming Tree',
    'Obelisk of Power',
    "Reaver's Row",
    'Star Spring',
    "Emperor's Dais",
    'The Dreaming Tree',
  ].map(normalize),
);

type Definition = { type: string; name: string; fullName?: string; domains: string[]; ability?: string };
export const banned = (card: Definition) => bans.has(normalize(card.fullName || card.name));
export function eligible(legend: string, card?: Definition) {
  return card?.type === 'Unit' && !signatureOwner(card) && card.name === legendChampion(legend);
}
export function checkDeck(cards: { code: string; count: number }[], catalog: Map<string, Definition>) {
  const issues = new Set<string>();
  const rows = cards.map((c) => ({ card: catalog.get(c.code), n: c.count }));
  const count = (...types: string[]) =>
    rows.reduce((n, r) => n + (r.card && types.includes(r.card.type) ? r.n : 0), 0);
  const main = count('Unit', 'Spell', 'Gear');
  if (main < 40) issues.add('Add ' + (40 - main) + ' main cards, including your chosen champion.');
  if (count('Legend') !== 1) issues.add('Include exactly one legend.');
  if (count('Rune') !== 12) issues.add('Use exactly 12 runes.');
  if (count('Battlefield') !== 3) issues.add('Include three different battlefields.');
  const legend = count('Legend') === 1 ? rows.find((r) => r.card?.type === 'Legend')?.card : undefined;
  if (legend && !rows.some((r) => eligible(legend.name, r.card)))
    issues.add('Include a champion unit matching ' + (legends[legend.name] || legend.name) + '.');
  const totals = new Map<string, number>();
  let signatureCount = 0;
  for (const { card: c, n } of rows) {
    if (!c) {
      issues.add('An unrecognized card needs review.');
      continue;
    }
    const name = c.fullName || c.name;
    const key = normalize(name);
    if (bans.has(key)) issues.add(name + ' is banned in Standard.');
    if (c.type === 'Token') issues.add(name + ' is a token. Remove it from the deck.');
    if (legend && !inDomains(legend, c)) issues.add(name + ' is outside your legend’s domains.');
    if (c.type === 'Legend' || c.type === 'Rune') continue;
    const total = (totals.get(key) || 0) + n;
    totals.set(key, total);
    const limit = c.type === 'Battlefield' || c.ability?.includes('[Unique]') ? 1 : 3;
    if (total > limit) issues.add(name + ' exceeds the limit of ' + limit + '.');
    if (signatures[name]) {
      signatureCount += n;
      if (legend && signatures[name] !== legends[legend.name])
        issues.add(name + ' requires ' + signatures[name] + '.');
    }
    if (c.name === 'Neeko') issues.add('Review Neeko’s optional additional legends manually.');
  }
  if (signatureCount > 3) issues.add('Reduce signature cards to three total.');
  return [...issues];
}

// Some Champion units have no corresponding Legend in this catalog. A subtitle
// alone is ambiguous (e.g. Allay and Masa). Signature units take precedence.
const championNames = new Set([
  ...Object.values(legends),
  'Akshan',
  'Anivia',
  'Aphelios',
  'Ashe',
  'Bard',
  'Blitzcrank',
  'Caitlyn',
  'Dr. Mundo',
  'Fizz',
  'Galio',
  'Gangplank',
  'Graves',
  'Heimerdinger',
  'Hwei',
  'Illaoi',
  'Janna',
  'Karma',
  'Karthus',
  'Katarina',
  'Kayle',
  'Kayn',
  "Kog'Maw",
  'Lulu',
  'Malzahar',
  'Morgana',
  'Nami',
  'Neeko',
  'Nidalee',
  'Nilah',
  'Nocturne',
  'Qiyana',
  'Rell',
  'Sona',
  'Soraka',
  'Swain',
  'Syndra',
  'Taric',
  'Tryndamere',
  'Twisted Fate',
  'Udyr',
  'Vayne',
  'Warwick',
  'Xerath',
  'Xin Zhao',
  'Yone',
  'Yuumi',
  'Zilean',
]);
export const legendChampion = (name: string): string | undefined =>
  Object.hasOwn(legends, name) ? legends[name] : undefined;
export function signatureOwner(card: Definition) {
  const key = card.fullName || card.name;
  return Object.hasOwn(signatures, key) ? signatures[key] : undefined;
}
export function role(card: Definition) {
  if (card.type === 'Legend') return 'Legend';
  if (signatureOwner(card)) return 'Signature';
  if (card.type === 'Unit' && championNames.has(card.name)) return 'Champion';
  return '';
}
export function inDomains(legend: Definition, card: Definition) {
  return card.domains.every((d) => d === 'Colorless' || legend.domains.includes(d));
}
export function cardSearch(card: Definition & { code: string }, query: string) {
  const text = [
    card.name,
    card.fullName,
    card.code,
    card.ability,
    role(card),
    card.type === 'Legend' ? legendChampion(card.name) : signatureOwner(card),
  ]
    .join(' ')
    .toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
export type DeckRow = { code: string; count: number; preferred?: boolean };
export function markedChampion(
  rows: { code: string; preferred?: boolean }[],
  legend: Definition | undefined,
  lookup: (code: string) => Definition | undefined,
) {
  const marked = rows.filter((r) => r.preferred === true);
  const pick = marked.length === 1 ? marked[0].code : undefined;
  return pick && legend && eligible(legend.name, lookup(pick)) ? pick : undefined;
}
