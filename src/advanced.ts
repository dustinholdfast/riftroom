// One target contract for menu options, payment and chain resolution.
type PickKind =
  | 'baseOrGear'
  | 'lowOrGear'
  | 'equipped'
  | 'salvage'
  | 'unit'
  | 'friendly'
  | 'enemy'
  | 'fieldUnit'
  | 'fieldEnemy'
  | 'fieldFriend'
  | 'baseFriend'
  | 'gear'
  | 'myGear'
  | 'permanent'
  | 'attacker'
  | 'enemyAttacker'
  | 'trash'
  | 'myTrash'
  | 'hidden'
  | 'ready'
  | 'discard'
  | 'show'
  | 'cost'
  | 'small'
  | 'recover';
type Rule = {
  effect: string;
  picks?: PickKind[];
  min?: number;
  field?: boolean;
  same?: boolean;
  partial?: boolean;
};
export const rules: Record<string, Rule> = {
  'rad-102-167': { effect: 'open', picks: ['friendly'], field: true, partial: true },
  'rad-135-167': { effect: 'salvage', picks: ['salvage', 'salvage', 'salvage'], min: 1, partial: true },
  'rad-142-167': { effect: 'mines', field: true, partial: true },
  'ven-035-166': { effect: 'empower', picks: ['unit'], partial: true },
  'ven-085-166': { effect: 'mind' },
  'ven-090-166': { effect: 'survive' },
  'ven-152-166': { effect: 'cheapCounter', partial: true },
  'unl-139-219': { effect: 'force', field: true, partial: true },
  'unl-142-219': { effect: 'exchange', picks: ['friendly', 'myTrash'] },
  'unl-204-219': { effect: 'deck', picks: ['fieldEnemy'] },
  'sfd-107-221': { effect: 'detach', picks: ['equipped', 'enemy'], partial: true },
  'sfd-111-221': { effect: 'assist', picks: ['show'], field: true, partial: true },
  'sfd-182-221': { effect: 'mechs', partial: true },
  'sfd-188-221': { effect: 'rush', partial: true },
  'sfd-198-221': { effect: 'army', partial: true },
  'sfd-202-221': { effect: 'borrow', picks: ['fieldEnemy'], partial: true },
  'ogn-025-298': { effect: 'stealTop', partial: true },
  'ogn-033-298': { effect: 'bargain', picks: ['enemy'] },
  'ogn-080-298': { effect: 'stealSpell', partial: true },
  'ogn-115-298': { effect: 'future', partial: true },
  'ogn-156-298': { effect: 'nonunit' },
  'ogn-179-298': { effect: 'sacGear' },
  'ogn-209-298': { effect: 'sacUnit' },
  'ogn-237-298': { effect: 'sacEnemy' },
  'ogn-244-298': { effect: 'reduce' },
  'ogn-268-298': { effect: 'powerBlast', field: true },
  'rad-013-167': { effect: 'smash', picks: ['permanent'] },
  'sfd-077-221': { effect: 'smash', picks: ['baseOrGear'], partial: true },
  'ven-003-166': { effect: 'smash', picks: ['gear'], partial: true },
  'sfd-005-221': { effect: 'smash', picks: ['gear'] },
  'rad-101-167': { effect: 'smash', picks: ['gear'], partial: true },
  'rad-124-167': { effect: 'burnBanish', picks: ['lowOrGear'] },
  'ven-066-166': { effect: 'blinkHere', picks: ['unit'], partial: true },
  'ven-089-166': { effect: 'digGear', partial: true },
  'ven-144-166': { effect: 'clone', partial: true },
  'ogn-062-298': { effect: 'dig', partial: true },
  'ogn-102-298': { effect: 'blinkBase', picks: ['friendly'] },
  'unl-184-219': { effect: 'blinkField', picks: ['friendly'], field: true },
  'sfd-200-221': { effect: 'blinkShot', picks: ['friendly', 'fieldEnemy'], partial: true },
  'rad-140-167': {
    effect: 'blinkMany',
    picks: ['friendly', 'friendly', 'friendly', 'friendly'],
    min: 1,
    partial: true,
  },
  'rad-056-167': { effect: 'gearShot', picks: ['myGear', 'fieldUnit'] },
  'rad-082-167': { effect: 'showShot', picks: ['show', 'unit'] },
  'rad-100-167': { effect: 'gold', partial: true },
  'rad-154-167': { effect: 'nextBuff', partial: true },
  'ven-034-166': { effect: 'reinforce', picks: ['friendly'], field: true, partial: true },
  'ven-083-166': { effect: 'duel', picks: ['friendly', 'enemy'], partial: true },
  'ven-103-166': { effect: 'recover', picks: ['trash', 'trash'], min: 1 },
  'ven-150-166': { effect: 'ready', picks: ['ready', 'ready', 'ready', 'ready'], min: 1 },
  'unl-013-219': { effect: 'doubleDamage', picks: ['unit'], partial: true },
  'unl-070-219': { effect: 'temporary', picks: ['gear'] },
  'unl-110-219': { effect: 'duel', picks: ['unit', 'unit'] },
  'unl-128-219': { effect: 'bounce', picks: ['friendly', 'enemy'] },
  'unl-134-219': { effect: 'stunBounce', picks: ['enemyAttacker'], partial: true },
  'unl-140-219': { effect: 'capture', picks: ['small'], partial: true },
  'unl-168-219': { effect: 'revive', picks: ['recover'], partial: true },
  'unl-175-219': { effect: 'rescue', picks: ['friendly'] },
  'unl-198-219': { effect: 'weaken', field: true, partial: true },
  'sfd-004-221': { effect: 'readyEntry', partial: true },
  'sfd-040-221': { effect: 'stun', picks: ['attacker'], partial: true },
  'sfd-080-221': { effect: 'scatter', picks: ['unit', 'unit', 'unit'], same: true, min: 1, partial: true },
  'sfd-114-221': { effect: 'duel', picks: ['friendly', 'fieldEnemy'], partial: true },
  'sfd-135-221': { effect: 'bounce', picks: ['gear'] },
  'sfd-145-221': { effect: 'swap', picks: ['fieldUnit', 'fieldUnit'], same: true, partial: true },
  'sfd-151-221': { effect: 'plusOne', picks: ['friendly', 'friendly'], partial: true },
  'sfd-154-221': { effect: 'soldier', partial: true },
  'ogn-008-298': { effect: 'discardShot', picks: ['discard', 'fieldUnit'] },
  'ogn-048-298': { effect: 'drawCost', picks: ['cost'], min: 0 },
  'ogn-053-298': { effect: 'boost', picks: ['friendly'], partial: true },
  'ogn-069-298': { effect: 'doubleTemporary', picks: ['friendly'] },
  'ogn-104-298': { effect: 'bounceChannel', picks: ['friendly'] },
  'ogn-105-298': { effect: 'six', picks: ['unit', 'unit'], min: 1 },
  'ogn-108-298': { effect: 'match', picks: ['friendly', 'friendly'] },
  'ogn-122-298': { effect: 'extraTurn' },
  'ogn-127-298': { effect: 'combatBlast' },
  'ogn-128-298': { effect: 'duel', picks: ['friendly', 'enemy'] },
  'ogn-145-298': { effect: 'fog' },
  'ogn-153-298': { effect: 'buffAll', partial: true },
  'ogn-169-298': { effect: 'bounce', picks: ['fieldUnit'] },
  'ogn-170-298': { effect: 'recover', picks: ['myTrash'] },
  'ogn-180-298': { effect: 'temporary', picks: ['permanent'] },
  'ogn-198-298': { effect: 'revive', picks: ['myTrash'] },
  'ogn-203-298': { effect: 'capture', picks: ['fieldEnemy'] },
  'ogn-206-298': { effect: 'plusTwo', picks: ['friendly', 'friendly'] },
  'ogn-220-298': { effect: 'stun', picks: ['fieldFriend', 'fieldEnemy'], same: true, partial: true },
  'ogn-221-298': { effect: 'fragileAll' },
  'ogn-233-298': { effect: 'teamFive' },
  'ogn-250-298': { effect: 'charge', picks: ['baseFriend'], field: true },
  'ogn-254-298': { effect: 'fragile', picks: ['unit'] },
  'ogn-262-298': { effect: 'stun', picks: ['fieldEnemy'], partial: true },
  'ogn-264-298': { effect: 'recover', picks: ['hidden', 'hidden'], min: 1, partial: true },
  'ogn-266-298': { effect: 'swing', field: true },
  'ogn-270-298': { effect: 'advance', picks: ['baseFriend'], field: true },
  'ogs-011-024': { effect: 'home', picks: ['fieldFriend', 'fieldFriend'], min: 1 },
  'ogs-020-024': { effect: 'rescue', picks: ['friendly'] },
  'ogs-024-024': { effect: 'teamTwo' },
};
type Piece = {
  attached?: string;
  equipmentMight?: number;
  iid: string;
  code: string;
  name: string;
  ownerId?: string;
  exhausted?: boolean;
  buffT?: number;
  mightSetT?: number;
  buff?: boolean;
};
type Board = {
  players: Record<
    string,
    { name: string; base: Piece[]; trash: Piece[]; hand: Piece[]; runesBoard: Piece[] }
  >;
  battlefields: { name: string; units: Piece[]; controllerId: string | null }[];
  showdown: { bfIdx: number; starterId: string } | null;
};
type Def = {
  type: string;
  ability?: string;
  might: number | null;
  energy: number | null;
  power: number | null;
  fullName?: string;
};
export function choices(
  s: Board,
  id: string,
  code: string,
  source: string,
  lookup: (key: string) => Def | undefined,
) {
  const list: { piece: Piece; place: string; zone: string; owner: string; field: number }[] = [];
  for (const [owner, p] of Object.entries(s.players)) {
    for (const zone of ['base', 'trash', 'runesBoard', 'hand'] as const) {
      if (zone === 'hand' && owner !== id) continue;
      for (const piece of p[zone]) list.push({ piece, owner: zone === 'base' ? piece.ownerId || owner : owner, zone, field: -1, place: p.name + ' · ' + zone });
    }
  }
  s.battlefields.forEach((b, i) =>
    b.units.forEach((piece) =>
      list.push({
        piece,
        owner: piece.ownerId!,
        zone: 'field',
        field: i,
        place: s.players[piece.ownerId!].name + ' · ' + b.name,
      }),
    ),
  );
  return (rules[code]?.picks || []).map((kind) =>
    list
      .filter(({ piece: u, zone, owner, field }) => {
        const d = lookup(u.code),
          mine = owner === id,
          gear = d?.type === 'Gear' || ['token-gold', 'token-bomb'].includes(u.code),
          unit = d?.type === 'Unit' || (!gear && u.code?.startsWith('token-'));
        if (zone === 'hand') return u.iid !== source && (kind === 'discard' || (kind === 'show' && unit));
        if (zone === 'trash' && kind === 'salvage')
          return (
            mine &&
            (unit || gear) &&
            !d?.ability?.includes('[Deploy]') &&
            (d?.energy || 0) <= 3 &&
            (d?.power || 0) <= 1
          );
        if (zone === 'trash')
          return kind === 'hidden'
            ? mine && d?.ability?.includes('[Hidden]')
            : unit &&
                (kind === 'trash' ||
                  (mine &&
                    (kind === 'myTrash' ||
                      (kind === 'recover' && (d?.energy ?? 0) <= 2 && (d?.power ?? 0) <= 1))));
        if (kind === 'ready') return !!u.exhausted;
        if (zone === 'runesBoard') return false;
        if (gear)
          return (
            kind === 'baseOrGear' ||
            kind === 'lowOrGear' ||
            kind === 'gear' ||
            kind === 'permanent' ||
            (kind === 'myGear' && mine)
          );
        if (!unit) return false;
        const here = field >= 0;
        const might = (u.mightSetT ?? d?.might ?? 0) + (u.equipmentMight || 0) + (u.buffT || 0) + Number(!!u.buff);
        switch (kind) {
          case 'unit':
            return true;
          case 'equipped':
            return mine && list.some((x) => x.piece.attached === u.iid);
          case 'friendly':
            return mine;
          case 'enemy':
            return !mine;
          case 'cost':
            return mine && !u.exhausted;
          case 'baseOrGear':
            return !here;
          case 'baseFriend':
            return !here && mine;
          case 'fieldFriend':
            return here && mine;
          case 'fieldEnemy':
            return here && !mine;
          case 'lowOrGear':
            return might <= 3;
          case 'small':
            return here && !mine && might <= 3;
          case 'permanent':
          case 'fieldUnit':
            return here && (code !== 'ogn-169-298' || might <= 3);
          case 'enemyAttacker':
          case 'attacker':
            return (
              field === s.showdown?.bfIdx && owner === s.showdown.starterId && (kind === 'attacker' || !mine)
            );
          default:
            return false;
        }
      })
      .map(({ piece, place, field }, i) => ({
        id: piece.iid,
        label: i + 1 + '. ' + (lookup(piece.code)?.fullName || piece.name) + ' · ' + place,
        place,
        field,
      })),
  );
}
export function validateChoices(
  s: Board,
  id: string,
  code: string,
  source: string,
  lookup: (key: string) => Def | undefined,
  ids: string[],
  field: number | null,
) {
  const rule = rules[code];
  if (!rule) return null;
  const options = choices(s, id, code, source, lookup);
  if (
    ids.length < (rule.min ?? options.length) ||
    ids.length > options.length ||
    new Set(ids).size !== ids.length
  )
    return 'Choose distinct targets.';
  const chosen = ids.map((key, i) => options[i].find((o) => o.id === key));
  if (chosen.some((o) => !o)) return 'That choice is no longer legal.';
  if (
    rule.same &&
    chosen.some((o) => o?.field !== chosen[0]?.field || (o?.field === -1 && o.place !== chosen[0]?.place))
  )
    return 'Choose targets at the same location.';
  if (rule.field) {
    if (field === null || !Number.isInteger(field) || !s.battlefields[field]) return 'Choose a battlefield.';
    const bf = s.battlefields[field];
    if (rule.effect === 'assist' && bf.controllerId !== id) return 'Choose a battlefield you control.';
    if (
      rule.effect === 'open' &&
      s.battlefields.some((b) => !b.controllerId && !b.units.some((u) => lookup(u.code)?.type === 'Unit')) &&
      (bf.controllerId || bf.units.some((u) => lookup(u.code)?.type === 'Unit'))
    )
      return 'Choose an open battlefield.';
    if (rule.effect === 'reinforce' && (bf.controllerId !== id || chosen[0]?.field === field))
      return 'Choose another battlefield you control.';
    if (
      rule.effect === 'weaken' &&
      !bf.units.some((u) => u.ownerId === id && lookup(u.code)?.type === 'Unit')
    )
      return 'Choose a battlefield with your units.';
  }
  return null;
}
