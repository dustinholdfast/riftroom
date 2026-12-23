import { build } from 'esbuild';
import assert from 'node:assert/strict';

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
 export { review } from './web/src/starfoil';
 export { start } from './web/src/Practice';
 export { cardDef } from './src/worker/game';
 export { botDeckCards } from './src/worker/bot';
`,
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  define: { 'import.meta.env.MODE': JSON.stringify('test') },
  write: false,
  loader: { '.css': 'empty' },
});
const mod = { exports: {} };
new Function('module', 'exports', bundle.outputFiles[0].text)(mod, mod.exports);
const { review, start, cardDef, botDeckCards } = mod.exports;
const line = (code, zone, quantity = 1) => ({ code, zone, quantity, name: cardDef(code).fullName });
const lines = botDeckCards().map(({ code }, i) =>
  line(code, i === 0 ? 'legend' : i === 1 ? 'champion' : 'main'),
);
lines.push(line('ogn-042-298', 'rune', 6), line('ogn-214-298', 'rune', 6));
for (const n of [157, 158, 159]) lines.push(line('rad-' + n + '-167', 'battlefield'));
const deck = { version: 1, game: 'riftbound', name: 'Twilight', lines };
const r = review(deck);
assert.deepEqual(r.errors, []);
assert.deepEqual(r.issues, []);
assert.equal(r.casual, null);
assert.equal(r.main, 40);
assert.equal(r.champion.count, 3);
assert.equal(
  r.cards.reduce((n, c) => n + c.count, 0),
  56,
);
assert.equal(
  Object.values(r.coverage).reduce((n, v) => n + v),
  56,
);
assert.throws(() => review({ ...deck, game: 'magic' }));
assert.throws(() => review({ ...deck, lines: [{ ...lines[0], quantity: -1 }] }));
const changed = (patch) =>
  review({ ...deck, lines: lines.map((l, i) => (i === 1 ? { ...l, ...patch } : l)) });
assert(changed({ zone: 'main' }).errors.length);
assert(changed({ name: 'wrong' }).errors.length);
assert(changed({ code: 'missing', name: 'Shen, Scourge of Shadows' }).errors.length);
assert(changed({ code: 'missing' }).notes.length);
const alt = changed(line('ven-042a-166', 'champion'));
assert.equal(alt.champion.code, 'ven-042a-166');
const p = start('normal', 'easy', alt.cards).players.practice;
assert.equal(p.legendCode, lines[0].code);
assert.equal(p.championZone[0].code, alt.champion.code);
console.log('PASS: Starfoil card mapping, validation, coverage, and chosen printing in guest practice');
