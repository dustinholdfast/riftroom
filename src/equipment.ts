// The catalog contains both "Equip" and "[Equip]". Only read the cost line,
// never numbers or Power symbols in the granted ability or reminder text.
type Definition = { type: string; name: string; ability?: string; domains: string[] };
export function equipPrice(def: Definition | undefined, might = 0, exhaust = false, weaponmaster = false) {
  if (def?.type !== 'Gear') return;
  const line = def.ability?.match(/^\[?Equip\]?\s+([^\n(]+)/m)?.[1];
  if (!line) return;
  const alternative = line.includes('or exhaust a friendly unit');
  const extra =
    alternative && exhaust
      ? 'exhaust'
      : line.includes('Kill a friendly unit')
        ? 'kill'
        : line.includes('Recycle 2')
          ? 'recycle'
          : line.includes('Spend 1 XP')
            ? 'xp'
            : undefined;
  const energy = Math.max(
    0,
    Number(line.match(/\[(\d+)\]/)?.[1] || 0) - (line.includes('reduced by the Might') ? might : 0),
  );
  const domains = line.includes('[A]') ? [] : def.domains;
  // Rule 821.1.c.3 only reduces the generic [A] component.
  const reduced = weaponmaster && line.includes('[A]');
  const power = !reduced && extra !== 'exhaust' && /\[[CA]\]/.test(line) ? 1 : 0;
  const label = [
    energy && energy + ' Energy',
    power && '1 ' + (domains.join('/') || 'any-domain') + ' Power',
    extra === 'xp' && '1 XP',
    extra === 'recycle' && 'Recycle 2 from trash',
    extra === 'exhaust' && 'Exhaust a friendly unit',
    extra === 'kill' && 'Kill a friendly unit',
  ]
    .filter(Boolean)
    .join(' + ');
  if (!label && !reduced) return;
  return { energy, power, domains, extra, alternative, label: label || 'Free' };
}

// Effect text is printed separately from the catalog's Equip cost.
export const gearText: Record<string, string> = {
  'rad-071-167': 'Shield 2',
  'rad-123-167': 'Tank',
  'rad-150-167': 'Ganking',
  'ven-011-166': '+2 Might this turn when moving to a battlefield.',
  'ven-027-166': '+2 Might at a battlefield with exactly one other friendly unit.',
  'ven-073-166': 'Blocks enemy movement effects.',
  'ven-137-166': 'Manual copy of another friendly unit.',
  'unl-019-219': 'Detaches and deals 4 at the end of your turn unless the wearer conquered.',
  'unl-039-219': '+1 Might at 3 or more XP.',
  'unl-096-219': 'Hunt 1',
  'unl-158-219': 'Gain 1 XP on play.',
  'unl-188-219': 'Draw 1 after conquering with at least 3 excess combat damage.',
  'sfd-009-221': 'Assault 2',
  'sfd-016-221': 'On attack or defense, deal 2 to an enemy here.',
  'sfd-030-221': 'Equipment hold and conquer effects work on both. Other triggers are manual.',
  'sfd-033-221': 'Tank',
  'sfd-042-221': '+2 Might on the turn it attaches.',
  'sfd-051-221': 'Breaks to heal, exhaust and recall the wearer instead of losing it.',
  'sfd-059-221': 'Manual copy of unit text.',
  'sfd-064-221': 'Shield 2',
  'sfd-073-221': 'Counts as a Mech for Mech buffs.',
  'sfd-086-221': 'Gain two exhausted Gold on hold.',
  'sfd-090-221': 'Banish the wearer on death. Activate at base to replay linked units.',
  'sfd-102-221': 'Deflect 1 against targeted spells. Ability costs are manual.',
  'sfd-108-221': 'Buff on conquer.',
  'sfd-115-221': 'Score an extra point on hold.',
  'sfd-118-221': 'Channel one exhausted rune on conquer.',
  'sfd-124-221': 'Discard then draw on conquer.',
  'sfd-133-221': 'Ganking',
  'sfd-134-221': 'Gain one exhausted Gold on conquer.',
  'sfd-139-221': 'Face-down play is manual.',
  'sfd-150-221': 'On hold or conquer, optionally play a unit from trash at base for its cost.',
  'sfd-153-221': 'Create a Recruit at the destination when moving.',
  'sfd-172-221': 'Draw a card when the wearer dies.',
  'sfd-186-221': 'Breaks if unattached at the beginning of your turn.',
  'sfd-190-221': 'On attack or defense, deal 2 to all enemies here.',
  'sfd-191-221': '+3 damage from spells and abilities while attached.',
  'sfd-192-221': 'Ready friendly units on play. Friendly units here gain Ganking.',
};
export function additionalMight(code: string, attachedThisTurn: boolean, xp: number, pair: boolean) {
  if (code === 'sfd-042-221' && attachedThisTurn) return 2;
  if (code === 'unl-039-219' && xp >= 3) return 1;
  if (code === 'ven-027-166' && pair) return 2;
  return 0;
}
