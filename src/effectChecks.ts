// Phase 4 baseline is the deployed e61e672 catalog. Each group has outcome tests.
export const effectChecks: Record<
  string,
  { baseline: 'Manual' | 'Partial'; evidence: string; scenario: string }
> = {};
function add(scenario: string, evidence: string, baseline: 'Manual' | 'Partial', codes: string) {
  for (const code of codes.split(' ')) effectChecks[code] = { baseline, evidence, scenario };
}
add(
  'power',
  'Exhaust matching gear for Power before recycling runes',
  'Manual',
  'sfd-222-221 sfd-226-221 sfd-229-221 sfd-231-221 sfd-234-221 sfd-238-221 ogn-040-298 ogn-081-298 ogn-120-298 ogn-163-298 ogn-204-298 ogn-245-298',
);
add('energy', 'Exhaust a ready source for one missing Energy', 'Manual', 'ogn-098-298 unl-093-219');
add('spellEnergy', 'Supply up to two Energy for spells only', 'Manual', 'ogs-014-024');
add(
  'legion',
  'Supply Energy after an earlier play this turn',
  'Manual',
  'ogn-253-298 ogn-302-298 ogn-302-star-298',
);
add('showdown', 'Supply Energy only in a showdown', 'Manual', 'unl-197-219 unl-234-219 unl-234-star-219');
add(
  'buff',
  'Exhaust the legend and pay one Energy to buff a friendly unit',
  'Manual',
  'ogn-257-298 ogn-304-298 ogn-304-star-298',
);
add(
  'recruit',
  'Exhaust the legend and pay one Energy to summon a Recruit',
  'Manual',
  'ogn-265-298 ogn-308-298 ogn-308-star-298',
);
add(
  'gank',
  'Exhaust the legend to grant Ganking this turn',
  'Manual',
  'ogn-267-298 ogn-309-298 ogn-309-star-298',
);
add(
  'tank',
  'Give a friendly unit Tank and exhaust the legend',
  'Partial',
  'ven-147-166 ven-193-166 ven-193-star-166',
);
add(
  'playBonus',
  'Choose a unit for one temporary Might on each unit play',
  'Manual',
  'unl-183-219 unl-227-219 unl-227-star-219',
);
add('controlled', 'Enter ready at a controlled battlefield', 'Manual', 'rad-149-167 rad-173-167');
add('goldEntry', 'Create four exhausted Gold on entry', 'Partial', 'sfd-174-221');
add('goldConquer', 'Create exhausted Gold on conquest', 'Partial', 'unl-222-219 sfd-069-221');
add('goldHold', 'Create two exhausted Gold on hold', 'Partial', 'sfd-152-221');
add('goldDeath', 'Create exhausted Gold on death', 'Manual', 'sfd-155-221');
add('goldMove', 'Create exhausted Gold on movement', 'Manual', 'sfd-130-221');
add('deathAlone', 'Draw when dying alone', 'Partial', 'sfd-036-221 unl-221-219');
add('deathTogether', 'Draw when dying alongside an ally', 'Partial', 'unl-156-219');
add('deathChannel', 'Channel an exhausted rune on death', 'Manual', 'ogn-216-298');
add('deathChannel', 'Channel an exhausted rune on death', 'Partial', 'unl-152-219');
add('deathRecruit', 'Create three Recruits on death', 'Manual', 'ogn-239-298');
add('deathHit', 'Choose an enemy for four damage on death', 'Manual', 'unl-067-219');
add('deathXp', 'Gain XP on another friendly death', 'Manual', 'unl-129-219');
add('firstDeath', 'Draw on the first friendly death per turn', 'Manual', 'ogn-118-298');
add('readyDeath', 'Enter ready after a unit died this turn', 'Partial', 'unl-008-219');
add('readyXp', 'Enter ready at Level 3', 'Manual', 'unl-151-219');
add('xp', 'Gain two XP on entry and one from Hunt', 'Partial', 'unl-034-219');
add('enterChannel', 'Channel one exhausted rune on entry', 'Partial', 'ogn-137-298');
add('legionBuff', 'Enter buffed after a prior play this turn', 'Manual', 'ogn-217-298');
add('trashDiscount', 'Reduce Energy by trash size', 'Manual', 'ogn-195-298');
add('legionDiscount', 'Reduce Energy by two after a previous play', 'Manual', 'ogn-012-298');
add('plus', 'Choose a unit for three temporary Might', 'Manual', 'ven-026-166');
add('stun', 'Choose a unit to stun on entry', 'Manual', 'ogn-051-298');
add('entryGank', 'Choose a unit for temporary Ganking', 'Manual', 'sfd-007-221');
add('ready', 'Ready another unit on entry', 'Manual', 'ogn-132-298');
add('allyBuff', 'Buff another friendly unit on entry', 'Manual', 'ogn-136-298');
add('enemyKill', 'Kill an enemy unit on entry', 'Manual', 'ogn-234-298');
add('returnUnit', 'Recover a unit from trash', 'Manual', 'ogn-165-298');
add('returnSpell', 'Recover a spell from trash', 'Manual', 'ogs-010-024');
add('entryWave', 'Deal three damage to units at battlefields', 'Manual', 'ogs-018-024');
add('allyPower', 'Gain two temporary Might on another unit play', 'Manual', 'ven-121-166');
add('allyPermanent', 'Gain a buff on another unit play', 'Manual', 'ogn-139-298');
add('gearReady', 'Ready on gear play', 'Manual', 'ogn-091-298');
add('spellBuff', 'Gain temporary Might on spell play', 'Manual', 'ogn-103-298');
add('targetDraw', 'Draw when chosen by your spell', 'Manual', 'sfd-142-221');
add('costDraw', 'Draw on a spell costing five or more Energy', 'Manual', 'ogs-021-024');
add('conquerDraw', 'Draw two on conquest with four units', 'Manual', 'ogs-023-024');
add('holdRecruit', 'Create a Recruit at base on hold', 'Manual', 'ogn-275-298');
add('holdBuff', 'Choose a unit at the held battlefield to buff', 'Manual', 'ogn-283-298');
add('holdWin', 'Win on hold with seven units', 'Manual', 'ogn-293-298');
add('forbidden', 'Prevent direct unit play at this battlefield', 'Manual', 'sfd-216-221');
add('conquerOnly', 'Require a conquest this turn before play', 'Manual', 'sfd-015-221');
add('home', 'Prevent movement back to base', 'Manual', 'unl-111-219 ogn-295-298 sfd-014-221');
add(
  'cross',
  'Move between battlefields with Ganking',
  'Manual',
  'sfd-096-221 ogs-009-024 ogn-125-298 ogn-297-298',
);
add('moveDraw', 'Draw on movement', 'Manual', 'sfd-048-221');
add('moveRecruit', 'Create a Recruit on movement to a battlefield', 'Manual', 'ogn-222-298');
add('moveBonus', 'Gain temporary Might on leaving this battlefield', 'Manual', 'ogn-277-298');
add(
  'stunAttack',
  'Choose an enemy here to stun on attack',
  'Partial',
  'ogn-238-298 ogn-238a-298 ven-184-166',
);
add('damageAttack', 'Choose an enemy here for one damage on attack', 'Manual', 'ogn-130-298');
add('waveAttack', 'Damage all enemies here on attack', 'Manual', 'ogn-148-298');
add('killAttack', 'Enter ready and kill damaged enemies here on attack', 'Partial', 'ogn-159-298');
add(
  'combat',
  'Apply conditional Might in shared combat calculations',
  'Manual',
  'ogn-055-298 ogn-065-298 sfd-159-221 ogs-013-024 ogn-294-298 unl-210-219 ogs-019-024',
);
add(
  'combat',
  'Apply conditional Might in shared combat calculations',
  'Partial',
  'ogn-015-298 ogn-240-298 ogn-240a-298 unl-154-219 ven-159-166 unl-208-219 rad-002-167 rad-077-167',
);
add('blast', 'Deal four to a battlefield unit and draw', 'Partial', 'ogn-024-298');
add('boost', 'Give two temporary Might and draw', 'Partial', 'ogn-058-298');
add('counter', 'Reject underpriced targets and counter a two Power spell', 'Partial', 'rad-041-167');
add('anthem', 'Ready friendly units and grant three temporary Might', 'Partial', 'rad-134-167');
add('channel', 'Channel an exhausted rune or draw if depleted', 'Partial', 'ogn-134-298');
add('fieldWave', 'Deal one to each battlefield unit', 'Partial', 'ogn-133-298');
add('entrySpell', 'Draw and grant ready entry this turn', 'Partial', 'ogn-129-298');
// Outcome tests cover these interactions, but further rules work is needed.
export const remaining: Record<string, string> = {};
for (const code of [
  'ogn-294-298',
  'sfd-159-221',
  'ogs-013-024',
  'ogn-240-298',
  'ogn-240a-298',
  'ven-159-166',
])
  remaining[code] = 'Combat totals include the modifier. Check Might outside combat manually.';
remaining['ogs-014-024'] =
  'The payment planner can spend two Energy on a spell. Unspent Energy cannot carry over.';
remaining['sfd-216-221'] = 'Direct plays are blocked. Check placement by other card effects.';
remaining['sfd-015-221'] = 'Direct plays require a conquest. Check placement by other card effects.';
remaining['ogn-118-298'] = 'Sequential deaths are tracked. Check simultaneous deaths manually.';
remaining['unl-129-219'] = 'Sequential deaths are tracked. Check simultaneous deaths manually.';
for (const code of ['unl-183-219', 'unl-227-219', 'unl-227-star-219', 'ven-121-166', 'ogn-139-298'])
  remaining[code] = 'Direct unit plays trigger the effect. Some token creation effects bypass play triggers.';
export const printedPower: Record<string, string> = {
  'rad-006-167': '1 Fury',
  'rad-009-167': '1 Fury',
  'rad-022-167': '1 Fury',
  'rad-041-167': '2 Calm',
  'rad-104-167': '1 Chaos',
  'rad-123-167': '1 Order',
  'rad-134-167': '1 Order',
};
add('ignoreTank', 'Ignore Tank during combat damage assignment', 'Partial', 'ven-004-166');
add('bonusDamage', 'Increase spell damage at this battlefield by one', 'Manual', 'ogn-296-298');
add('readyToken', 'Recruits enter ready while this unit is in play', 'Manual', 'sfd-171-221 sfd-171a-221');
for (const code of ['sfd-171-221', 'sfd-171a-221'])
  remaining[code] = 'Some token creation effects bypass entry triggers.';
