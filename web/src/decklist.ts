import { legendChampion, markedChampion } from '../../src/validation';
import type { CatalogCard } from './Builder';
import type { DeckCard } from './api';

const sections: Record<string, string[]> = {
  legend: ['Legend'],
  champion: ['Unit'],
  unit: ['Unit'],
  gear: ['Gear'],
  spell: ['Spell'],
  battlefield: ['Battlefield'],
  rune: ['Rune'],
  sideboard: ['Unit', 'Gear', 'Spell'],
};
const key = (s: string) => s.trim().replace(/’/g, "'").replace(/\s+/g, ' ').toLowerCase();
export const copies = (rows: DeckCard[]) => rows.reduce((sum, c) => sum + c.count, 0);

export function exportDecklist(cards: DeckCard[], preferred?: string, sideboard: DeckCard[] = []) {
  const lines = (rows: DeckCard[]) =>
    rows.map((c) => c.count + ' ' + (c.fullName || c.name) + ' (' + c.code + ')').join('\n');
  return (
    (preferred ? '# Preferred Champion ' + preferred + '\n' : '') +
    lines(cards) +
    (sideboard.length ? '\n\nSideboard (' + copies(sideboard) + ')\n' + lines(sideboard) : '')
  );
}

export function parseDecklist(text: string, cards: CatalogCard[]) {
  const names = new Map<string, CatalogCard[]>();
  const byCode = new Map(cards.map((c) => [c.code, c]));
  for (const c of cards) {
    const owner = c.type === 'Legend' && legendChampion(c.name);
    const aliases = [c.fullName, c.name];
    if (owner) aliases.push(owner + ', ' + c.name);
    for (const alias of new Set(aliases.filter(Boolean))) {
      const k = key(alias);
      if (!names.has(k)) names.set(k, []);
      names.get(k)!.push(c);
    }
  }
  const main = new Map<string, DeckCard>(),
    reserves = new Map<string, DeckCard>();
  const unmatched: string[] = [];
  let section = '',
    expected: number | undefined,
    actual = 0,
    champion: string | undefined;
  const finish = () => {
    if (expected !== undefined && actual !== expected)
      unmatched.push(section + ' expected ' + expected + ', found ' + actual);
  };
  // Accept Markdown hard breaks as well as ordinary clipboard text.
  const input = text.replace(/\\[ \t]*(?:\r?\n|$)/g, '\n');
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const header = line.match(/^([a-z]+?)s?\s*(?:\((\d+)\))?:?$/i);
    if (header && Object.hasOwn(sections, header[1].toLowerCase())) {
      finish();
      section = header[1].toLowerCase();
      expected = header[2] === undefined ? undefined : Number(header[2]);
      actual = 0;
      continue;
    }
    const match = line.match(/^(\d{1,2})\s*x?\s+(.+)$/i);
    if (!match || !Number(match[1])) {
      unmatched.push(line);
      continue;
    }
    const count = Number(match[1]);
    actual += count;
    const suffix = match[2].match(/\s*\(([^)]+)\)\s*$/);
    const name = key(suffix ? match[2].slice(0, suffix.index) : match[2]);
    const candidates = names.get(name)?.filter((c) => !section || sections[section].includes(c.type)) ?? [];
    const hit =
      candidates.find((c) => c.code === suffix?.[1]) ??
      candidates.filter((c) => key(c.fullName) === name).at(-1) ??
      candidates.at(-1);
    if (!hit) {
      unmatched.push(line);
      continue;
    }
    if (section === 'champion') {
      if (champion || count !== 1) {
        unmatched.push(line);
        continue;
      }
      champion = hit.code;
    }
    const target = section === 'sideboard' ? reserves : main;
    const prev = target.get(hit.code);
    if (prev) prev.count += count;
    else
      target.set(hit.code, {
        code: hit.code,
        name: hit.name,
        fullName: hit.fullName,
        imageUrl: hit.imageUrl,
        count,
      });
  }
  finish();
  const rows = [...main.values()],
    sideboard = [...reserves.values()];
  const preferred = champion ?? input.match(/^# Preferred Champion ([\w-]+)\s*$/m)?.[1];
  const legends = rows.filter((r) => byCode.get(r.code)?.type === 'Legend');
  if (preferred && legends.length === 1 && legends[0].count === 1) {
    const code = markedChampion(
      rows.map((r) => ({ ...r, preferred: r.code === preferred })),
      byCode.get(legends[0].code),
      (code) => byCode.get(code),
    );
    if (code) main.get(code)!.preferred = true;
  }
  if (champion && !main.get(champion)?.preferred) unmatched.push('Choose a Champion matching your Legend.');
  if (rows.length > 200 || sideboard.length > 200 || [...rows, ...sideboard].some((c) => c.count > 99))
    unmatched.push('Limit each list to 200 printings and 99 copies per printing.');
  return { cards: rows, sideboard, unmatched };
}
