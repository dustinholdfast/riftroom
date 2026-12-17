import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { g } from './fixture.mjs';
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
export * from './src/validation';
export * from './web/src/DeckRoles';
export * from './web/src/api';
export * from './web/src/lobby';
export {exportDecklist, copies} from './web/src/decklist';
export * from './src/worker/lineup';
`,
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  packages: 'external',
  loader: { '.css': 'empty' },
  write: false,
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(
  mod,
  mod.exports,
  createRequire(import.meta.url),
);
const r = mod.exports,
  db = JSON.parse(readFileSync('data/cards.json'));
const lookup = (code) => db.find((c) => c.code === code);
const eye = lookup('ven-147-166'),
  chosen = lookup('ven-042-166'),
  other = lookup('ven-138-166');
for (const l of db.filter((c) => c.type === 'Legend')) {
  assert.equal(r.role(l), 'Legend');
  assert.ok(r.cardSearch(l, r.legendChampion(l.name)));
  assert.ok(db.some((c) => r.eligible(l.name, c) && r.role(c) === 'Champion'));
}
assert.ok(r.cardSearch(eye, 'shen'));
assert.ok(r.cardSearch(chosen, 'Shen scourge'));
assert.equal(r.role(lookup('ven-120-166')), '');
assert.equal(r.role(lookup('unl-041-219')), '');
assert.equal(r.role(lookup('rad-085-167')), 'Champion');
assert.equal(r.role(lookup('ogs-018-024')), 'Signature');
assert.ok(!r.eligible('Dark Child', lookup('ogs-018-024')));
assert.ok(
  r.fits(
    db.find((c) => c.name === 'Shadow Dash'),
    eye,
  ),
);
assert.ok(
  !r.fits(
    db.find((c) => c.name === 'Spinning Axe'),
    eye,
  ),
);
assert.ok(!r.fits(lookup('rad-006-167'), eye));
assert.ok(
  !r.fits(
    db.find((c) => c.fullName === 'Draven, Vanquisher'),
    db.find((c) => c.name === 'Glorious Executioner'),
  ),
);
const raw =
  '# Preferred Champion ' +
  chosen.code +
  '\n' +
  [eye, chosen, other].map((c, i) => (i === 1 ? 2 : 1) + ' ' + c.fullName + ' (' + c.code + ')').join('\n');
const { cards, unmatched } = r.parseDecklist(raw, db);
assert.deepEqual(unmatched, []);
assert.equal(cards.filter((c) => c.preferred).length, 1);
assert.equal(cards[1].code, chosen.code);
assert.ok(!r.parseDecklist(raw.replace(chosen.code, eye.code), db).cards.some((c) => c.preferred));
const example = readFileSync('tests/lillia.txt','utf8');
for (const text of [example,example.replaceAll('\n','\\\r\n')]) {
  const result=r.parseDecklist(text,db);
  assert.deepEqual(result.unmatched,[]);
  const {cards,sideboard}=result;
  assert.equal(r.copies(cards),56);
  assert.equal(r.copies(sideboard),10);
  const count=type=>r.copies(cards.filter(c=>lookup(c.code).type===type));
  assert.equal(count('Unit')+count('Gear')+count('Spell'),40);
  assert.equal(count('Rune'),12);
  assert.equal(count('Battlefield'),3);
  assert.equal(cards.find(c=>lookup(c.code).type==='Legend').name,'Bashful Bloom');
  assert.equal(cards.find(c=>c.preferred).fullName,'Lillia, Fae Fawn');
  for (const zone of [cards,sideboard]) assert.equal(zone.find(c=>c.name==='Sprite Fountain').count,1);
  assert.equal(sideboard.find(c=>c.name==='Tomb-Raider Barbara').count,2);
  assert.equal(r.validateList(cards,false),null);
  assert.deepEqual(r.parseDecklist(r.exportDecklist(cards,cards.find(c=>c.preferred).code,sideboard),db),result);
}
for (const bad of ['Legend (2)','1 Unknown, Bashful Bloom','1 Dr. Mundo, Missing','1 Janna, Savior']) {
  const original=bad.startsWith('Legend')?'Legend (1)':bad.includes('Mundo')?'1 Dr. Mundo, Expert':bad.includes('Janna')?'1 Lillia, Fae Fawn':'1 Lillia, Bashful Bloom';
  assert.ok(r.parseDecklist(example.replace(original,bad),db).unmatched.length);
}
console.log('PASS: Lillia sectioned list, Markdown breaks, sideboard and export round trip');
globalThis.location = new URL('https://example.test/');
const direct = JSON.parse(new URL(r.roomWsUrl('ABCDEF', 'Test', cards)).searchParams.get('deck'));
const buildGame = (deckCards) => g.buildGame([{ userId: 'one', name: 'test', deckCards }]);
for (const list of [direct, r.roster(JSON.stringify(cards))]) {
  assert.equal(list.filter((x) => x.preferred).length, 1);
  const game = buildGame(list),
    p = game.players.one;
  assert.equal(p.preferredChampion, chosen.code);
  assert.equal(p.mainDeck.length, 3);
  assert.equal(p.hand.length, 0);
  assert.equal(g.forViewer({ game }, 'one').game.players.one.preferredChampion, chosen.code);
  assert.ok(!JSON.stringify(g.forViewer({ game }, 'two')).includes('preferredChampion'));
  assert.equal(g.takeChampion(game, 'one', other.code), null);
  assert.equal(p.championZone[0].code, other.code);
  assert.ok(!p.preferredChampion);
}
assert.ok(
  !buildGame([eye, { ...chosen, preferred: true }, { ...other, preferred: true }]).players.one
    .preferredChampion,
);
assert.ok(!buildGame([eye, { ...lookup('rad-104-167'), preferred: true }]).players.one.preferredChampion);
assert.ok(!buildGame([eye, chosen]).players.one.preferredChampion);
console.log(
  'PASS: role labels, searches, import, preference privacy, room and queue setup, override and legacy decks',
);
