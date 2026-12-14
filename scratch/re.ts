const t1 = "[Action] (Play on your turn or in showdowns.) This can't be countered. Deal 4 to an enemy Calm ([G]) unit.";
console.log('dmg:', /Deal (\d+) to (an enemy |a |an |the )?(?:enemy |friendly )?(?:([A-Z][a-z]+) \([A-Z]\) )?unit/.exec(t1)?.slice(0, 4));
const t2 = "Give a unit –[S] this turn equal to the number of exhausted units you control.";
console.log('buff:', /Give (?:a|an|your|this) ?(?:friendly |enemy )?unit ([+-–])(\d+) \[S\]/.exec(t2)?.slice(0, 3));
