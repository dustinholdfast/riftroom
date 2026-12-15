import { checkDeck, eligible } from '../validation';
import { support } from '../support';
import { cardDef } from './game';
import { botDeckCards } from './bot';

import type { DeckRow as Row } from '../validation';
export function validateList(raw: unknown, ranked: boolean) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 200) return 'Choose a saved deck.';
  const rows = raw as Row[];
  if (
    rows.some(
      (r) =>
        !r ||
        typeof r.code !== 'string' ||
        !Number.isInteger(r.count) ||
        r.count < 1 ||
        r.count > 99 ||
        !cardDef(r.code),
    ) ||
    rows.reduce((n, r) => n + r.count, 0) > 200
  )
    return 'Review card codes and quantities.';
  const defs = new Map(rows.map((r) => [r.code, cardDef(r.code)!]));
  if (ranked) {
    const issues = checkDeck(rows, defs);
    if (issues.length) return issues[0];
    if ([...defs.values()].some((c) => support(c) === 'Unsupported'))
      return 'Replace unsupported cards before ranked play.';
  }
  const count = (type: string) =>
    rows.reduce((n, r) => n + (defs.get(r.code)?.type === type ? r.count : 0), 0);
  const legend = [...defs.values()].find((c) => c.type === 'Legend');
  if (!legend || count('Legend') !== 1 || ![...defs.values()].some((c) => eligible(legend.name, c)))
    return 'Include one legend and a matching champion.';
  if (count('Unit') + count('Gear') + count('Spell') < 5) return 'Include at least five main cards.';
  return null;
}
export function roster(json: string | undefined) {
  if (!json) return botDeckCards();
  if (json === 'reactions') return botDeckCards('hard');
  const rows = JSON.parse(json) as Row[];
  return rows.flatMap(({ code, count, preferred }) => {
    const c = cardDef(code)!;
    return Array.from({ length: count }, (_, i) => ({
      code,
      name: c.name,
      imageUrl: c.imageUrl,
      ...(preferred === true && i === 0 ? { preferred: true } : {}),
    }));
  });
}
