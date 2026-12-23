import {gearText} from './equipment';
import { effectChecks, remaining } from './effectChecks';
import { reviewed } from './review';
import { rules } from './advanced';
import overrides from '../data/spell-fx.json';

const automated = new Set([
  'ven-042-166',
  'ven-042a-166',
  'ven-170-166',
  'sfd-035-221',
  'sfd-110-221',
  'sfd-110a-221',
  'ogn-066-298',
  'ogn-066a-298',
  'sfd-006-221',
  'ogs-016-024',
  'sfd-157-221',
  'ogn-211-298',
  'sfd-158-221',
  'ogn-082-298',
  'unl-027-219',
  'ven-020-166',
  'unl-123-219',
  'rad-047-167',
  'sfd-204-221',
  'ogn-022-298',
  'ogn-138-298',
  'ogn-201-298',
  'ogs-002-024',
  'ven-048-166',
  'unl-092-219',
  'unl-097-219',
  'unl-157-219',
  'rad-009-167',
  'rad-049-167',
]);
const abilities = new Set([
  'unl-222-219',
  'sfd-069-221',
  'sfd-152-221',
  'sfd-174-221',
  'ogn-159-298',
  'unl-001-219',
  'rad-002-167',
  'rad-044-167',
  'unl-154-219',
  'sfd-036-221',
  'unl-221-219',
  'unl-156-219',
  'ogn-075-298',
  'ven-007-166',
  'rad-001-167',
  'rad-023a-167',
]);
export const labels = ['Automated', 'Partial', 'Manual', 'Unsupported'] as const;
type Entry = {
  domains?: string[];
  power?: number | null;
  code: string;
  type?: string;
  ability?: string;
  fx?: unknown[];
  kw?: object;
  act?: unknown;
};
export function support(c: Entry) {
  if (!c?.type) return 'Unsupported';
  if(c.ability?.includes('[Weaponmaster]'))return 'Partial';
  if (c.type === 'Gear' && /\bEquip\b/.test(c.ability || '')) return 'Partial';
  if (effectChecks[c.code]) return remaining[c.code] ? 'Partial' : 'Automated';
  if (reviewed[c.code]) return reviewed[c.code].result;
  if (automated.has(c.code) || c.type === 'Rune' || (c.type === 'Unit' && !c.ability)) return 'Automated';
  if (c.type === 'Spell') {
    const rule = rules[c.code];
    if (rule) return rule.partial ? 'Partial' : 'Automated';
    return c.fx?.length || Object.hasOwn(overrides, c.code) ? 'Partial' : 'Unsupported';
  }
  if (
    abilities.has(c.code) ||
    c.act ||
    Object.keys(c.kw || {}).some((k) => ['assault', 'shield', 'hunt', 'tank', 'deploy'].includes(k))
  )
    return 'Partial';
  if (['Legend', 'Battlefield', 'Unit', 'Gear'].includes(c.type)) return 'Manual';
  return 'Unsupported';
}
const notes: Record<string, string> = {
  blinkMany: 'Up to four units return to their current location. Other destinations require manual play.',
  digGear: 'Equipment and units play at base. Optional Empower is manual.',
  clone: 'Creates a Shadow Clone. Its attack trigger and Flow are manual.',
  cheapCounter: 'Counters the top spell only. Taking control is manual.',
  stealSpell: 'Takes the top spell with its existing choices.',
  rush: 'Only ordinary units and base gear play automatically. Other cards stay banished.',
  future: 'Only ordinary units and base gear play automatically. Other cards stay banished.',
  stealTop: 'Only ordinary units and base gear play automatically. Other cards stay banished.',
  mines: 'Bombs resolve in board order with automatic damage targets.',
  mechs: 'Recognizes Mech tokens, Breakneck Mech and Mega-Mech.',
  army: 'Counts gear with Equip and readies the first two soldiers.',
  boost: 'Extra buff strength applies to tracked buffs only.',
  buffAll: 'Buffs the team without spending existing buffs.',
  empower: 'Tracks Empowered. Only Punching Poro gets an automatic Might bonus.',
  detach: 'Uses the first tracked attachment.',
  gold: 'Creates exhausted Gold. Ready Gold can pay for Power.',
  readyEntry: 'Face-down play is manual.',
  open: 'Ganking is tracked. Movement restrictions are not fully automated.',
  capture: 'Uses the low-Might option without spending XP.',
};
export function supportNote(c: Entry) {
  if (c.type === 'Gear' && /\bEquip\b/.test(c.ability || ''))
    return 'Equip and printed Might are automated. '+(gearText[c.code]||'Check other printed text manually.');
  if(c.ability?.includes('[Weaponmaster]'))return 'Weaponmaster can transfer friendly Equipment on play. Other abilities may require manual play.';
  if (effectChecks[c.code]) return remaining[c.code] || 'Core effect checked in an outcome test.';
  const check = reviewed[c.code];
  if (check) return check.evidence + '. ' + (check.gap || 'Core effect checked in a focused scenario.');
  if (c.power && c.domains?.length === 0)
    return 'Missing domain in catalog. Casual play accepts any basic rune for Power. Verify the printed cost and effects.';
  const status = support(c);
  if (status === 'Automated') return 'Core effect automated. Unusual interactions may need review.';
  if (status === 'Unsupported') return 'Unavailable in rules mode.';
  if (status === 'Manual') return 'Card text requires manual play at a freeform table.';
  return (
    notes[rules[c.code]?.effect] ||
    'Only the base effect or selected abilities are automated. Check optional costs, keywords and timing.'
  );
}
