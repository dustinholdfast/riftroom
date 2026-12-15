// Each group is tied to a state assertion in tests/outcomes.mjs. Codes are printings.
// Keep unresolved clauses in the partial group even when a base effect passes.
export type Review = {
  baseline: 'Partial' | 'Manual' | 'Automated';
  result: 'Automated' | 'Partial';
  evidence: string;
  gap?: string;
};
export const reviewed: Record<string, Review> = {};
function group(codes: string, baseline: Review['baseline'], evidence: string, gap?: string) {
  for (const code of codes.split(' ')) {
    if (reviewed[code]) throw Error('Duplicate review ' + code);
    reviewed[code] = { baseline, result: gap ? 'Partial' : 'Automated', evidence, gap };
  }
}
group(
  'rad-088-167 ven-118-166 unl-036-219 unl-099-219 unl-100-219 unl-225-219 sfd-156-221 ogn-052-298 ogn-054-298 ogn-210-298 ogn-215-298 ogs-005-024 ogs-007-024',
  'Partial',
  'Printed combat bonuses, damage order or Hunt rewards',
);
group(
  'ogn-009-298 ogn-029-298 ogn-085-298 ogn-248-298 ogs-003-024 ogs-022-024',
  'Partial',
  'Damage amount and target location',
);
group('sfd-087-221 ogn-114-298', 'Partial', 'Cards drawn and remaining deck size');
group(
  'sfd-097-221 ogn-154-298 ogn-004-298 ogn-050-298',
  'Partial',
  'Temporary modifier and end-of-turn cleanup',
);
group('ogn-064-298', 'Partial', 'Counter removes the pending spell without resolving it');
group('ogs-012-024', 'Partial', 'Reject a base target before removing a battlefield unit');
group('unl-180-219', 'Partial', 'Remove units on both sides and preserve gear');
group('rad-079-167', 'Partial', 'Base damage on both sides excludes battlefield units');
group('rad-059-167', 'Partial', 'Damage followed by the missing two-card draw');
group('ogn-229-298', 'Partial', 'Base targets now resolve without a battlefield restriction');
group(
  'ven-051-166',
  'Partial',
  'One Mech with the correct Might',
  'Playing from trash using Flow remains manual.',
);
group(
  'ven-056-166',
  'Partial',
  'Two cards drawn without an extra draw',
  'Predict ordering and recycling remain manual.',
);
group('ogn-087-298', 'Partial', 'Entry draw with Tank');
group('ogn-038-298', 'Manual', 'Entry draw counts friendly Mighty units');
group('rad-099-167', 'Manual', 'Each player draws once in a duel');
group('unl-040-219', 'Partial', 'Entry draw at the XP threshold');
group('sfd-027-221', 'Manual', 'Low-hand readiness and hold draws');
group('ogn-096-298', 'Manual', 'Owner draws when the unit dies');
group(
  'sfd-167-221',
  'Manual',
  'Death draw at the Mighty threshold',
  'Check contextual combat bonuses when testing the Might threshold.',
);
group('unl-172-219 unl-172a-219', 'Partial', 'Death draw with a controller-specific beginning phase bonus');
group('ogn-280-298', 'Manual', 'Extra card on hold');
group('rad-160-167', 'Manual', 'Bonus hold point with an empty rune deck');
group('sfd-217-221', 'Manual', 'Conquest draw counts other controlled fields');
group('sfd-185-221 sfd-242-221', 'Manual', 'Legend draw on a decisive combat win');
group('sfd-091-221', 'Manual', 'Optional entry choice between a card and a buff');
group('ogn-066-298', 'Automated', 'Winning hold ends play before channel and draw');
