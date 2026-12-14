import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bundle = await build({
  entryPoints: ['src/worker/game.ts'], bundle: true, platform: 'node', format: 'esm', write: false,
});
const { buildGame } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const catalog = JSON.parse(readFileSync('data/cards.json','utf8'));
const pick = type => catalog.find(c => c.type === type);
const unit = pick('Unit'), rune = pick('Rune'), field = pick('Battlefield'), legend = pick('Legend');
const run = deckCards => buildGame([{userId:'a', name:'Player', deckCards}]);
const game = run([legend,field,...Array(12).fill(rune),unit,pick('Token')]);
const player = game.players.a;
assert.deepEqual(player.mainDeck.map(c=>c.code),[unit.code]);
assert.equal(player.legendCode,legend.code);
assert.equal(game.battlefields[0].code,field.code);
assert.deepEqual(player.runeDeck.map(c=>c.code),Array(12).fill(rune.code));
assert.equal(run([unit,rune]).players.a.runeDeck.length,12);
assert.equal(run([unit,...Array(15).fill(rune)]).players.a.runeDeck.length,12);
const legacy = run([unit]);
assert.equal(legacy.players.a.legendCode,null);
assert.equal(legacy.players.a.runeDeck.length,12);
assert.equal(legacy.battlefields.length,1);
console.log('PASS: deck separation, selected cards, rune limits, main-only decks');
