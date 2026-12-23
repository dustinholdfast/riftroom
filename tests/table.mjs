import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
 export * from './src/combat';
 export * from './src/worker/clock';
 export * from './src/worker/game';
 export * from './src/worker/lineup';
 export * from './web/src/Match';
 export * from './web/src/Hand';
 export {start} from './web/src/Practice';
`,
  },
  loader: { '.css': 'empty' },
  platform: 'node',
  format: 'cjs',
  define: { 'import.meta.env.MODE': JSON.stringify('test') },
  packages: 'external',
  bundle: true,
  write: false,
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(
  mod,
  mod.exports,
  createRequire(import.meta.url),
);
const t = mod.exports;
const g = t.start('normal', 'easy');
const me = g.players.practice;
g.activePlayer = 'practice';
g.phase = 'main';
g.chain = [];
g.showdown = null;
g.decisions = [];
g.awaiting = [];
const unit = me.championZone[0];
const lookup = t.cardDef;
const d = lookup(unit.code);
const defs = { [unit.code]: d };
const target = { ...unit, buff: true, bonus: 1, buffT: 2, mightSetT: 3, shieldT: 2 };
assert.equal(t.might(target, false, lookup), 7);
assert.equal(t.canTarget({ fx: [{ maxMight: 6 }] }, target, 'practice', defs, false), false);
assert.equal(t.canTarget({ fx: [{ maxMight: 7, bf: true }] }, target, 'practice', defs, true), true);
assert.equal(t.canTarget({ fx: [{ maxMight: 7, bf: true }] }, target, 'practice', defs, false), false);
const rival = { ...target, iid: 'x', ownerId: 'rival', stunned: true };
const duel = t.combat([target, rival, { ...target, code: 'token-bomb' }], 'practice', lookup);
assert.equal(duel.atk.length, 1);
assert.equal(duel.defMight, 0);
assert.equal(duel.strength(rival, true), 9 + (d.kw.shield || 0));
const clock = t.deadline(g, () => true, undefined, 0);
assert.equal(clock.until, 180000);
assert.equal(
  t.deadline(g, () => true, clock, 5555),
  clock,
);
assert.equal(t.deadline(g, (id) => id === 'practice', clock, 1000).until, 91000);
assert.equal(
  t.deadline(g, () => false, clock),
  undefined,
);
const hand = [{ ...unit, iid: 'hand' }];
me.hand = hand;
const { createElement } = createRequire(import.meta.url)('react');
const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server');
const render = () =>
  renderToStaticMarkup(createElement(t.Hand, { userId: 'practice', game: g, defs, fallback: () => '' }));
me.runesBoard = [];
assert.match(render(), /Need [0-9]+ energy|Need power/);
me.runesBoard = Array.from({ length: 12 }, () => ({ domain: d.domains[0], exhausted: false }));
assert.match(render(), /1 ready to play/);
g.chain = [{ code: 'other' }];
g.awaiting = ['opponent'];
assert.match(render(), /0 ready to play/);
assert.equal(t.validateList([{ count: -1, code: unit.code }], true), 'Review card codes and quantities.');
console.log('PASS: live Might, targets, combat, clock transitions, rendered hand and timing');
