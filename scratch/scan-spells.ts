// Coverage scan v2: cards.json fx + spell-fx.json overrides vs engine-known kinds.
import { readFileSync } from 'fs';
import cardDb from '../data/cards.json';
const overrides = JSON.parse(readFileSync('data/spell-fx.json', 'utf8')) as Record<string, { fx: { k: string }[] }>;
const KNOWN = new Set(['dmg','kill','banish','buff','shield','stun','heal','ready','readyAll','aoeShield','aoeDmgBF','aoeDmgBases','tank','assault','bounce','moveHome','draw','xp','channelEx','counter','move','mightSet','mightDouble','prevent','tokenUnits','drawPerBf','debuffPerExhausted','buffPerTags','dmgFromShield','banishThenReturn','banishOrBounce','killLow','killAll','bounceAll']);
const db = cardDb as { code: string; name: string; type: string; fx?: { k: string }[] }[];
const spells = db.filter((c) => c.type === 'Spell');
let covered = 0;
const missing: string[] = [];
for (const s of spells) {
  const fx = (s.fx || []).length ? s.fx : overrides[s.code]?.fx || [];
  if (fx.length && fx.every((f) => KNOWN.has(f.k))) covered++;
  else missing.push(`${s.name} [${s.code}] fx=${JSON.stringify(fx)}`);
}
console.log(`spells: ${spells.length} | implemented: ${covered} | not yet: ${missing.length}`);
for (const m of missing) console.log(' ', m);
