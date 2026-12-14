// One-off parser: turn raw spell ability text into engine fx entries.
// Emits data/spell-fx.json (code -> {fx, needUnit, unitScope, needBf}) + a coverage report.
import { readFileSync, writeFileSync } from 'fs';
const db = JSON.parse(readFileSync('data/cards.json', 'utf8')) as {
  code: string; name: string; type: string; fx?: object[]; ability?: string; kw?: Record<string, unknown>;
}[];
const NUMWORD: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };

function scopeOf(text: string): string {
  if (/\benemy\b/.test(text)) return 'enemy';
  if (/\b(friendly|your|you control)\b/.test(text)) return 'friendly';
  return 'any';
}
function maxMightOf(text: string): number | undefined {
  const m = text.match(/(\d+) \[S\] or less/) || text.match(/Might (\d+) or less/);
  return m ? Number(m[1]) : undefined;
}

type Fx = { k: string; n?: number; dom?: string; scope?: string; bf?: boolean; maxMight?: number; nFromMight?: boolean; [k: string]: unknown };

const parse = (name: string, code: string, raw: string): { fx: Fx[]; needUnit: boolean; unitScope?: string; needBf?: boolean } | null => {
  const text = raw.replace(/\n/g, ' ').replace(/\[OLD TEXT\].*$/, '');
  const fx: Fx[] = [];
  const push = (f: Fx) => fx.push(f);

  // ordered effect extraction
  const patterns: [RegExp, (m: RegExpMatchArray) => void][] = [
    [/Deal (\d+) to (an enemy |a |an |the |that |up to one )?(?:enemy |friendly )?(?:([A-Z][a-z]+) \(\[[A-Z]\]\) )?unit/, (m) => {
      const dom = m[3] ? { Calm: 'Calm', Fury: 'Fury', Body: 'Body', Mind: 'Mind', Order: 'Order', Chaos: 'Chaos' }[m[3]] : undefined;
      push({ k: 'dmg', n: Number(m[1]), scope: /enemy/.test(m[0]) ? 'enemy' : 'any', ...(dom ? { dom } : {}) });
    }],
    [/Give a unit [–-]\[S\] this turn equal to the number of exhausted units you control/, () => push({ k: 'debuffPerExhausted', scope: 'any' })],
    [/Give (?:a unit|it) \+1 \[S\] this turn for each of the following tags/, () => push({ k: 'buffPerTags', n: 2, scope: 'any' })],
    [/Give (?:a|an|your|this) ?(?:friendly |enemy )?(?:([A-Z][a-z]+) \(\[[A-Z]\]\) )?unit[^.]*? ([+-–])(\d+) \[S\]/, (m) => {
      const n = (m[2] === '-' || m[2] === '–' ? -1 : 1) * Number(m[3]);
      const dom = m[1] ? { Calm: 'Calm', Fury: 'Fury', Body: 'Body', Mind: 'Mind', Order: 'Order', Chaos: 'Chaos' }[m[1]] : undefined;
      push({ k: 'buff', n, scope: scopeOf(m[0]), ...(dom ? { dom } : {}) });
    }],
    [/Give it ([+-–])(\d+) \[S\]/, (m) => push({ k: 'buff', n: (m[1] === '-' || m[1] === '–' ? -1 : 1) * Number(m[2]), scope: 'any' })],
    [/Give (?:a|an|your) ?(?:friendly |enemy )?unit \[Shield (\d+)\]/, (m) => push({ k: 'shield', n: Number(m[1]), scope: 'friendly' })],
    [/Give a unit \[Assault (\d+)\]|give it \[Assault (\d+)\]/, (m) => push({ k: 'assault', n: Number(m[1] || m[2]), scope: scopeOf(m[0]) })],
    [/\[Assault\] this turn equal to its Might/, () => push({ k: 'assault', nFromMight: true, scope: 'friendly' })],
    [/base Might becomes (\d+)/, (m) => push({ k: 'mightSet', n: Number(m[1]), scope: 'any' })],
    [/double a unit's Might/, () => push({ k: 'mightDouble', scope: 'any' })],
    [/Prevent the next (\d+) damage/, (m) => push({ k: 'prevent', n: Number(m[1]), scope: 'any' })],
    [/Kill (?:any number of )?(?:an enemy |an |a |the |your )?(?:enemy |friendly )?(?:([A-Z][a-z]+) \(\[[A-Z]\]\) )?(unit or gear|unit|gear|units)/, (m) => {
      const dom = m[1] ? { Calm: 'Calm', Fury: 'Fury', Body: 'Body', Mind: 'Mind', Order: 'Order', Chaos: 'Chaos' }[m[1]] : undefined;
      push({ k: 'kill', scope: /enemy/.test(m[0]) ? 'enemy' : 'any', ...(dom ? { dom } : {}), ...(m[2] === 'gear' ? { gear: true } : {}) });
    }],
    [/Kill all units?\.?/, () => push({ k: 'killAll' })],
    [/Return all units and gear to their owners'? hands?/, () => push({ k: 'bounceAll' })],
    [/Play (?:a|two|an?) (?:ready )?(\d+) \[S\] [\w' ]+? unit tokens?/, (m) => push({ k: 'tokenUnits', n: Number(m[1]), might: Number(m[1]), scope: 'friendly' })],
    [/Play a ready [\w' ]+? unit token to your base/, () => push({ k: 'tokenUnits', n: 1, might: 1, scope: 'friendly' })],
    [/Play a (\d+) \[S\] [\w' ]+? unit token\.?/, (m) => push({ k: 'tokenUnits', n: 1, might: Number(m[1]), scope: 'friendly' })],
    [/Look at the top (\d+) cards? of your Main Deck/, () => push({ k: 'draw', n: 1 })],
    [/Counter an enemy spell/, () => push({ k: 'counter' })],
    [/Kill (?:any number of friendly|your) .*token/, () => push({ k: 'killTokens', scope: 'friendly' })],
    [/Banish (?:that many units|a friendly unit)/, () => push({ k: 'banishThenReturn', scope: 'friendly' })],
    [/Banish (?:an? |the )?(?:enemy |friendly )?(?:([A-Z][a-z]+) \(\[[A-Z]\]\) )?(?:unit|gear|unit or gear)/, (m) => {
      const dom = m[1] ? { Calm: 'Calm', Fury: 'Fury', Body: 'Body', Mind: 'Mind', Order: 'Order', Chaos: 'Chaos' }[m[1]] : undefined;
      push({ k: 'banish', scope: /enemy/.test(text) ? 'enemy' : 'any', ...(dom ? { dom } : {}) });
    }],
    [/If it has 3 \[S\] or less.*kill|kill it if it has 3 \[S\] or less/, () => push({ k: 'killLow', n: 3 })],
    [/Return (?:up to \d+ )?(?:any number of )?(?:enemy |friendly )?(?:([A-Z][a-z]+) \(\[[A-Z]\]\) )?units? (?:with [^.]*)?to their owners'? hands?/, (m) => {
      const dom = m[1] ? { Calm: 'Calm', Fury: 'Fury', Body: 'Body', Mind: 'Mind', Order: 'Order', Chaos: 'Chaos' }[m[1]] : undefined;
      push({ k: 'bounce', scope: /enemy/.test(text) ? 'enemy' : 'any', ...(dom ? { dom } : {}) });
    }],
    [/Move (?:an? |the |any number of )?(?:friendly |enemy )?unit/, () => {
      push({ k: 'move', scope: scopeOf(text), ...(maxMightOf(text) ? { maxMight: maxMightOf(text) } : {}) });
    }],
    [/\[Stun\](?: an| a| the)? (?:enemy )?unit/, () => push({ k: 'stun', scope: /enemy/.test(text) ? 'enemy' : 'any' })],
    [/Draw (\d+)/, (m) => push({ k: 'draw', n: Number(m[1]) })],
    [/draw 1 for each battlefield you (?:or allies )?control/, () => push({ k: 'drawPerBf' })],
    [/Ready (?:up to (\d+) units?, gear, and\/or runes|a unit)/, (m) => {
      if (m[1]) push({ k: 'readyMulti', n: Number(m[1]) });
      else push({ k: 'ready', scope: 'friendly' });
    }],
    [/Play (two|three|four) 1 \[S\] \w+ unit tokens?/, (m) => push({ k: 'tokenUnits', n: NUMWORD[m[1]], scope: 'friendly' })],
    [/Ready a unit, then deal damage equal to its \[Shield\]/, () => { /* handled by shield+dmgFromShield below */ }],
    [/deal damage equal to its \[Shield\] to an enemy unit/, () => push({ k: 'dmgFromShield', scope: 'enemy' })],
    [/\[Buff\] a friendly unit and \[Stun\] an enemy unit/, () => {
      push({ k: 'buff', n: 1, scope: 'friendly' });
      push({ k: 'stun', scope: 'enemy' });
    }],
    [/Return up to 2 units from trashes to their owners' hands/, () => push({ k: 'bounceFromTrash', n: 2 })],
    [/If it has 3 \[S\] or less, banish it\. Otherwise, return it to its owner's hand/, () => push({ k: 'banishOrBounce', n: 3 })],
  ];
  for (const [re, fn] of patterns) {
    const m = text.match(re);
    if (m) fn(m);
  }
  if (!fx.length) return null;
  const targeters = fx.filter((f) => ['dmg', 'kill', 'banish', 'buff', 'shield', 'stun', 'heal', 'ready', 'assault', 'bounce', 'move', 'mightSet', 'mightDouble', 'prevent', 'banishThenReturn', 'banishOrBounce', 'killLow', 'dmgFromShield'].includes(f.k));
  const scopes = new Set(targeters.map((f) => f.scope || 'any'));
  const needUnit = targeters.length > 0 && new Set(targeters.map((f) => f.k)).size >= 1 && !(fx.length === 1 && ['draw', 'tokenUnits', 'drawPerBf', 'readyMulti', 'killTokens', 'bounceFromTrash'].includes(fx[0].k));
  return {
    fx,
    needUnit: targeters.length > 0 && !(['tokenUnits', 'readyMulti', 'killTokens', 'bounceFromTrash'].some((k) => fx.some((f) => f.k === k)) && fx.length === 1),
    unitScope: scopes.size === 1 ? [...scopes][0] : undefined,
    needBf: fx.some((f) => f.k === 'move' || f.k === 'aoeShield' || f.k === 'aoeDmgBF'),
  };
};

const out: Record<string, { fx: Fx[]; needUnit: boolean; unitScope?: string; needBf?: boolean }> = {};
let ok = 0;
const unhandled: string[] = [];
for (const c of db) {
  if (c.type !== 'Spell') continue;
  if ((c.fx || []).length) continue; // already vendored
  const parsed = parse(c.name, c.code, c.ability || '');
  if (parsed) { out[c.code] = parsed; ok++; }
  else unhandled.push(`${c.name} [${c.code}] :: ${(c.ability || '').replace(/\n/g, ' ').slice(0, 110)}`);
}
writeFileSync('data/spell-fx.json', JSON.stringify(out, null, 1));
console.log(`parsed ${ok} of 181 into data/spell-fx.json`);
console.log(`\nunhandled (${unhandled.length}):`);
for (const u of unhandled) console.log(' ', u);
