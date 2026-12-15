import { rules } from './advanced';
import overrides from '../data/spell-fx.json';

// The hand menu and the resolver must agree on targets and available effects.
const effects: Record<string, object> = {
  ...overrides,
  'rad-047-167': { fx: [{ k: 'fanfare' }] },
  'sfd-204-221': { fx: [{ k: 'readyAll', n: 0 }] },
  'ogn-022-298': { fx: [{ k: 'destroyGear' }] },
  'ogn-138-298': { fx: [{ k: 'catalyst' }] },
  'ogn-201-298': { fx: [{ k: 'redraw' }] },
  'ogs-002-024': { fx: [{ k: 'enemyBlast', n: 3 }], needBf: true },
};

export function applyEffects<T extends { code: string; fx?: unknown[] }>(cards: T[]): T[] {
  for (const card of cards) {
    // Explicit corrections take precedence over inferred effects in both clients.
    if (card.code === 'rad-059-167') card.fx = [{ k: 'dmg', n: 10 }, { k: 'draw', n: 2 }];
    if (card.code === 'ogn-229-298') card.fx = [{ k: 'kill' }];
    if (card.code === 'ven-051-166') card.fx = [{ k: 'mech' }];
    if (card.code === 'ven-056-166') card.fx = [{ k: 'draw', n: 2 }];
    if (rules[card.code]) {
      Object.assign(card, { fx: [{ k: 'advanced' }], needUnit: false, needBf: false, addCost: false });
      continue;
    }
    if (card.code === 'rad-029-167')
      card.fx = [
        { k: 'draw', n: 1 },
        { k: 'channelEx', n: 1 },
      ];
    if (card.code === 'ogn-058-298')
      card.fx = [
        { k: 'buff', n: 2 },
        { k: 'draw', n: 1 },
      ];
    if (!card.fx?.length && Object.hasOwn(effects, card.code)) Object.assign(card, effects[card.code]);
  }
  return cards;
}
