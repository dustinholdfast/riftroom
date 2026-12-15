import { support, supportNote, labels } from './support';
import { reviewed } from './review';
import { rules } from './advanced';
import { applyEffects } from './spells';

type Entry = Omit<Parameters<typeof support>[0], 'fx'> & {
  name: string;
  fullName?: string;
  set: string;
  type: string;
  fx?: { k: string }[];
};
const corrected = new Set([
  'rad-059-167',
  'ven-056-166',
  'ogn-229-298',
  'ven-051-166',
  'ogn-087-298',
  'ogn-038-298',
  'unl-040-219',
  'sfd-027-221',
  'rad-099-167',
  'ogn-096-298',
  'sfd-167-221',
  'unl-172-219',
  'unl-172a-219',
  'ogn-280-298',
  'rad-160-167',
  'sfd-217-221',
  'sfd-185-221',
  'sfd-242-221',
  'sfd-091-221',
  'ogn-066-298',
]);
const families: [RegExp, string][] = [
  [/\b(equip|attach|equipment|weaponmaster)\b/i, 'Equipment'],
  [/\b(kill|deathknell|dies?|trash|revive|banish)\b/i, 'Removal and recovery'],
  [/\b(when i hold|conquer|score|control here)\b/i, 'Control and scoring'],
  [/\b(move|ganking|recall)\b/i, 'Movement'],
  [/\b(draw|discard|predict|recycle|reveal)\b/i, 'Hand and deck'],
  [/\b(hidden|face.?down|hide)\b/i, 'Hidden cards'],
  [/\b(empower|level|xp|hunt)\b/i, 'Levels and XP'],
  [/\b(energy|cost|rune|channel|power)\b/i, 'Resources'],
  [/\b(buff|damage|stun|assault|shield|attack|defend|combat|tank|might)\b/i, 'Combat'],
  [/\b(token|recruit|gold)\b/i, 'Tokens'],
  [/\b(ready|exhaust)\b/i, 'Readiness'],
  [/\b(reaction|showdown|action|chain|counter)\b/i, 'Timing'],
];
export function audit(input: Entry[]) {
  const cards = applyEffects(input.map((c) => ({ ...c })));
  return cards.map((c) => {
    const check = reviewed[c.code],
      status = support(c),
      baseline = check?.baseline ?? status;
    const topics = families.filter(([pattern]) => pattern.test(c.ability || '')).map(([, name]) => name);
    const engine =
      rules[c.code]?.effect ||
      c.fx?.map((f) => f.k).join(' + ') ||
      (c.act ? 'Activated ability' : c.type === 'Rune' ? 'Basic rune' : Object.keys(c.kw || {}).join(', '));
    const flags: string[] = [];
    if (c.power && !c.domains?.length) flags.push('Missing Power domain');
    if (c.type === 'Spell' && !c.fx?.length) flags.push('No spell handler');
    if (c.type === 'Token') flags.push('Reference marker');
    const work = corrected.has(c.code) ? 'Fixed' : check ? 'Verified' : 'Baseline';
    const note =
      status === 'Manual'
        ? 'Manual resolution required. ' + (c.ability || 'Check this entry.')
        : status === 'Unsupported'
          ? 'Reference marker. Cannot be played as a card.'
          : supportNote(c);
    return {
      code: c.code,
      name: c.fullName || c.name,
      type: c.type,
      set: c.set,
      baseline,
      status,
      work,
      topics: topics.length ? topics : ['Other'],
      engine: engine || check?.evidence || '—',
      note,
      flags,
      ability: c.ability || '',
      evidence: check?.evidence || (c.type === 'Spell' ? 'Cast and resolution smoke suite' : 'Catalog scan'),
    };
  });
}
export type Row = ReturnType<typeof audit>[number];
export function totals(rows: Row[]) {
  return labels.map((status) => ({
    status,
    count: rows.filter((r) => r.status === status).length,
    before: rows.filter((r) => r.baseline === status).length,
  }));
}
export function csv(rows: Row[]) {
  const quote = (value: string) =>
    '"' + (/^[=+@-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';
  return [
    [
      'Code',
      'Name',
      'Type',
      'Set',
      'Before',
      'Support',
      'Review',
      'Topics',
      'Engine',
      'Evidence',
      'Notes',
      'Flags',
    ],
    ...rows.map((r) => [
      r.code,
      r.name,
      r.type,
      r.set,
      r.baseline,
      r.status,
      r.work,
      r.topics.join(' / '),
      r.engine,
      r.evidence,
      r.note,
      r.flags.join(' / '),
    ]),
  ]
    .map((row) => row.map(quote).join(','))
    .join('\r\n');
}
