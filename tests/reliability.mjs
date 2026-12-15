import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      "export * from './src/worker/game';export * from './src/advanced';export * from './src/support';export {forViewer} from './src/worker/room';",
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const g = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);
const db = JSON.parse(readFileSync('data/cards.json', 'utf8'));
assert.deepEqual(db, JSON.parse(readFileSync('web/public/cards.json', 'utf8')));
const spells = db.filter((c) => c.type === 'Spell');
const tally = (rows) =>
  Object.fromEntries(g.labels.map((label) => [label, rows.filter((c) => g.support(c) === label).length]));
console.log('Spells', tally(spells), 'All cards', tally(db));
assert.equal(spells.length, 271);
for (const c of spells) assert(g.cardDef(c.code).fx.length, c.code);
if (process.argv[2])
  writeFileSync(
    process.argv[2],
    [
      'Code,Name,Type,Support,Effect,Notes',
      ...db.map((c) =>
        [
          c.code,
          c.fullName,
          c.type,
          g.support(c),
          g.rules[c.code]?.effect ||
            g
              .cardDef(c.code)
              .fx?.map((f) => f.k)
              .join(' + '),
          g.supportNote(c),
        ]
          .map((x) => '"' + String(x || '').replaceAll('"', '""') + '"')
          .join(','),
      ),
    ].join('\n'),
  );
const basic =
  db.find((c) => c.type === 'Unit' && c.energy <= 2 && !c.power && c.might >= 1 && !c.ability) ||
  db.find((c) => c.name === 'Stalwart Poro');
const gear = db.find((c) => c.type === 'Gear' && c.ability?.includes('[Equip]'));
const hidden = db.find((c) => c.type === 'Unit' && c.ability?.includes('[Hidden]'));
function make(code, id = 'a') {
  const d = typeof code === 'string' ? g.cardDef(code) : code;
  return {
    iid: crypto.randomUUID(),
    code: d.code,
    name: d.name,
    ownerId: id,
    damage: 0,
    buffT: 0,
    shieldT: 0,
    tankT: false,
    assaultT: 0,
    cantMove: false,
    exhausted: false,
    stunned: false,
  };
}
function fixture(code) {
  const s = g.buildGame(
    ['a', 'b'].map((userId) => ({ name: userId, userId, deckCards: Array(40).fill(basic) })),
  );
  Object.assign(s, { status: 'playing', activePlayer: 'a', phase: 'main', turn: 3 });
  const p = s.players.a,
    o = s.players.b,
    d = g.cardDef(code),
    spell = make(d);
  p.hand = [spell, make(basic), make(basic), make(basic)];
  o.hand = [
    make(basic, 'b'),
    make(
      db.find((c) => c.type === 'Spell' && c.domains.includes('Mind')),
      'b',
    ),
  ];
  p.runesBoard = Array.from({ length: 16 }, () => ({
    ...make(basic),
    domain: d.domains.find((x) => x !== 'Colorless') || 'Calm',
    exhausted: false,
  }));
  p.base = [make(basic), make(basic), make(gear)];
  p.base[2].attached = p.base[0].iid;
  p.base[1].exhausted = true;
  o.base = [make(basic, 'b'), make(gear, 'b')];
  p.trash = [make(basic), make(basic), make(hidden), make(hidden)];
  const field = s.battlefields[0];
  field.code='fixture-field'; // Isolate the tested card from random battlefield bonuses.
  field.controllerId = 'a';
  field.units = [make(basic), make(basic), make(basic, 'b'), make(basic, 'b')];
  field.units.push({ ...make(gear), code: 'token-bomb' });
  return { s, p, o, field, spell, d };
}
function pass(s) {
  for (const uid of [...s.awaiting]) assert.equal(g.passPriority(s, uid), null);
}
function cast(t, ids = [], idx = null, amount = 1) {
  const { s, spell } = t;
  assert.equal(g.playCard(s, 'a', spell.iid, idx, null, null, null, ids, amount), null, spell.code);
  pass(s);
}
for (const [code, rule] of Object.entries(g.rules)) {
  try {
    const t = fixture(code),
      { s, p, o, spell, d, field } = t;
    assert.equal(d.type, 'Spell');
    if (['cheapCounter', 'stealSpell'].includes(rule.effect)) {
      s.chain = [{ id: 'previous', code: 'ogn-064-298', ownerId: 'b', name: 'spell', fx: [] }];
      s.awaiting = ['a'];
    }
    if (rule.picks?.some((x) => x.toLowerCase().includes('attacker')) || rule.effect === 'combatBlast')
      s.showdown = { bfIdx: 0, starterId: 'b', focusId: 'a', passed: 0 };
    const opts = g.choices(s, 'a', code, spell.iid, g.cardDef);
    const ids = [];
    for (const list of opts) {
      const pick = list.find(
        (x) =>
          !ids.includes(x.id) &&
          (!rule.same || x.field === 0) &&
          (rule.effect !== 'reinforce' || x.field === -1),
      );
      if (pick) ids.push(pick.id);
    }
    const idx = rule.field ? (rule.effect === 'open' ? 1 : 0) : null;
    assert.equal(g.validateChoices(s, 'a', code, spell.iid, g.cardDef, ids, idx), null);
    const before = structuredClone(s);
    if (opts.length) {
      assert(g.playCard(s, 'a', spell.iid, idx, null, null, null, ['invalid']));
      assert.deepEqual(s, before);
    }
    cast(t, ids, idx);
    let count = 0;
    while (s.decisions?.length) {
      assert(++count < 15);
      const q = s.decisions[0];
      const viewer = g.forViewer({ game: s }, 'spectator').game;
      assert.deepEqual(viewer.decisions[0].options, []);
      assert.equal(viewer.decisions.length, 1);
      assert(g.endTurn(s, 'a'));
      const selected = q.options.slice(0, q.count).map((o) => o.id);
      assert(g.decide(s, 'spectator', q.key, selected));
      assert.equal(g.decide(s, q.who, q.key, selected), null);
      assert(g.decide(s, q.who, q.key, selected));
    }
    assert(!p.hand.some((u) => u.iid === spell.iid));
    assert(!s.chain.some((x) => x.code === code));
    switch (rule.effect) {
      case 'extraTurn':
        assert.equal(p.banished[0].code, code);
        assert.equal(g.endTurn(s, 'a'), null);
        assert.equal(s.activePlayer, 'a');
        break;
      case 'burnBanish':
        assert.equal(p.banished.length, 1);
        assert.equal(p.trash.length, 7);
        break;
      case 'teamFive':
        assert.equal(p.base[0].buffT, 5);
        assert.equal(p.base[2].buffT, 0);
        break;
      case 'teamTwo':
        assert.equal(p.base[0].buffT, 2);
        break;
      case 'ready':
        assert.equal(p.base[1].exhausted, false);
        break;
      case 'soldier':
        assert.equal(g.effectiveMight(p.base.at(-1), false), 2);
        break;
      case 'stun':
        assert(field.units.some((x) => x.stunned));
        break;
      case 'rescue':
        assert(p.base[0].rescue);
        break;
      case 'swing':
        assert.equal(field.units[0].buffT, 1);
        break;
      case 'recover':
        assert.equal(p.hand.length, 3 + ids.length);
        break;
      case 'stealSpell':
        assert.equal(s.chain[0].ownerId, 'a');
        break;
      case 'cheapCounter':
        assert.equal(s.chain.length, 0);
        break;
      case 'survive':
        assert.equal(
          [...p.base, ...o.base, ...field.units].filter((u) => g.cardDef(u.code)?.type === 'Unit').length,
          2,
        );
        break;
      case 'fog':
        assert(s.fog);
        break;
      case 'temporary':
        assert(p.base[2].temporary);
        break;
      case 'drawCost':
        assert.equal(p.hand.length, 5);
        assert(p.base[0].exhausted);
        break;
    }
  } catch (e) {
    console.error(code, rule.effect, e.message.slice(0, 400));
    process.exit(1);
  }
}
console.log(
  'PASS',
  Object.keys(g.rules).length,
  'advanced casts, invalid choices, decision privacy and replay rejection',
);
{
  const { s, p, spell } = fixture('rad-029-167');
  p.runesBoard = [];
  const before = structuredClone(s);
  assert(g.playCard(s, 'a', spell.iid, null, null, p.base[0].iid));
  assert.deepEqual(s, before);
}
{
  const t = fixture('ogn-206-298'),
    { s, p, spell } = t;
  const ids = p.base.slice(0, 2).map((u) => u.iid);
  assert(g.playCard(s, 'a', spell.iid, null, null, null, null, [ids[0], ids[0]]));
  assert.equal(g.playCard(s, 'a', spell.iid, null, null, null, null, ids), null);
  assert(g.moveUnit(s, 'a', ids[0], 0));
  p.base.shift();
  pass(s);
  assert.equal(p.base[0].buffT, 2);
}
{
  const t = fixture('ogs-020-024'),
    { s, p, field } = t;
  const saved = field.units[0];
  cast(t, [saved.iid]);
  field.units = [saved, { ...make(basic, 'b'), buffT: 10 }];
  g.resolveCombat(s, 0, 'b');
  assert(p.base.includes(saved));
  assert(saved.exhausted);
  assert.equal(saved.damage, 0);
  assert(!saved.rescue);
}
{
  const { s, p, spell } = fixture('ven-048-166');
  assert.equal(g.playCard(s, 'a', spell.iid, null), null);
  assert.equal(p.hand.length, 4);
}
{
  const { s, field } = fixture('rad-002-167');
  const aura = make('rad-002-167'),
    enemy = { ...make(basic, 'b'), mightSetT: 2 };
  field.units = [{ ...make(basic), mightSetT: 1 }, aura, enemy];
  g.resolveCombat(s, 0, 'a');
  assert(field.units.includes(aura));
  assert(!field.units.includes(enemy));
}
console.log('PASS payment rollback, chain targets, rescue, entry triggers and deployed aura');

let old = 0;
for (const c of spells.filter((c) => !g.rules[c.code])) {
  const { s, p, d, spell, field } = fixture(c.code);
  const dom = d.fx.find((f) => f.dom)?.dom;
  const target = make(
    dom ? db.find((x) => x.type === 'Unit' && x.domains.includes(dom)) : basic,
    d.unitScope === 'friendly' ? 'a' : 'b',
  );
  target.mightSetT = 1;
  field.units.push(target);
  if (d.fx.some((f) => f.k === 'counter')) {
    const other = c.code === 'rad-041-167' ? 'unl-110-219' : 'ogn-058-298';
    s.chain = [{ code: other, ownerId: 'b', name: 'prior', id: 'prior', fx: [], targetIid: p.base[0].iid }];
    s.awaiting = ['a'];
    s.spellsPlayed.b = 2;
  }
  const error = g.playCard(
    s,
    'a',
    spell.iid,
    d.needBf ? 0 : null,
    d.needUnit ? target.iid : null,
    d.addCost ? p.base[0].iid : null,
  );
  assert.equal(error, null, c.code + ' ' + error);
  pass(s);
  while (s.decisions?.length) {
    const q = s.decisions[0];
    assert.equal(
      g.decide(
        s,
        q.who,
        q.key,
        q.options.slice(0, q.count).map((x) => x.id),
      ),
      null,
    );
  }
  assert(!s.chain.some((item) => item.id !== 'prior'), c.code);
  old++;
}
assert.equal(old + Object.keys(g.rules).length, spells.length);
console.log('PASS cast and resolution smoke checks across', spells.length, 'spells');
{
  const t = fixture('ogn-066-298'),
    { s, p, field } = t;
  field.units = [make('ogn-066-298'), make('ven-042-166')];
  const n = p.hand.length;
  g.beginTurn(s);
  assert.equal(p.score, 2);
  assert.equal(p.hand.length, n + 2);
  assert(g.forViewer({ game: s }, 'a').game.players.a.mainDeck.every((x) => x === null));
  assert(p.mainDeck.every((x) => x));
}
{
  const t = fixture('ogn-105-298'),
    { s, p, spell, field } = t;
  const target = field.units[2];
  const u = make('sfd-036-221', 'b');
  field.units = [u];
  const n = s.players.b.hand.length;
  assert.equal(g.playCard(s, 'a', spell.iid, null, null, null, null, [u.iid]), null);
  assert(g.passPriority(s, 'b'));
  pass(s);
  assert.equal(s.players.b.hand.length, n + 1);
}
{
  const t = fixture('sfd-006-221'),
    { s, p, spell, field } = t;
  assert.equal(g.playCard(s, 'a', spell.iid, null), null);
  assert.equal(spell.exhausted, false);
  field.units = [make(basic, 'b')];
  field.controllerId = 'b';
  assert.equal(g.moveUnit(s, 'a', spell.iid, 0), null);
  assert.equal(s.showdown.focusId, 'a');
  assert(g.endTurn(s, 'a'));
  assert.equal(g.passPriority(s, 'a'), null);
  assert.equal(g.passPriority(s, 'b'), null);
  assert.equal(s.showdown, null);
}
console.log('PASS hold scoring, private deck order, death triggers, priority and movement showdown');

{
  const t = fixture('ogs-002-024');
  const { s, field } = t;
  const enemy = { ...make(basic, 'b'), mightSetT: 6, preventT: 1 };
  field.units = [enemy];
  cast(t, [], 0);
  assert.equal(enemy.damage, 2);
  assert.equal(s.impacts.at(-1).delta, -2);
  assert.equal(s.impacts.at(-1).iid, enemy.iid);
  assert.equal(g.endTurn(s, 'a'), null);
  assert.equal(s.impacts.at(-1).delta, 2);
  assert.equal(enemy.damage, 0);
  assert.notEqual(s.impacts[0].id, s.impacts[1].id);
}
console.log('PASS damage and healing feedback after prevention and turn cleanup');
