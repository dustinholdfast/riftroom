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
    const activation = legendActions[card.code];
    if (activation) Object.assign(card, { act: activation });
    if (card.code === 'ogn-024-298')
      Object.assign(card, {
        needBf: false,
        needUnit: true,
        fx: [
          { k: 'dmg', n: 4, bf: true },
          { k: 'draw', n: 1 },
        ],
      });
    if (card.code === 'ogn-134-298') card.fx = [{ k: 'channelOrDraw' }];
    if (card.code === 'ogn-133-298')
      Object.assign(card, { needUnit: false, needBf: false, fx: [{ k: 'fieldDamage', n: 1 }] });
    if (card.code === 'ogn-129-298') card.fx = [{ k: 'readyEntryDraw' }];
    // Explicit corrections take precedence over inferred effects in both clients.
    if (card.code === 'rad-059-167')
      card.fx = [
        { k: 'dmg', n: 10 },
        { k: 'draw', n: 2 },
      ];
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

const legendActions: Record<string, object> = {};
function activation(codes: string, k: string, energy: number, unitScope?: string) {
  for (const code of codes.split(' '))
    legendActions[code] = { energy, exhaust: true, needUnit: !!unitScope, unitScope, fx: [{ k }] };
}
activation('ogn-257-298 ogn-304-298 ogn-304-star-298', 'permanentBuff', 1, 'friendly');
activation('ogn-265-298 ogn-308-298 ogn-308-star-298', 'summonRecruit', 1);
activation('ogn-267-298 ogn-309-298 ogn-309-star-298', 'giveGanking', 0, 'any');
