import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
 export * from './src/worker/game'; export * from './src/worker/bot'; export * from './src/support';
 export * from './src/review';export * from './src/combat'; export * from './src/worker/room';`,
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const g = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
const basic = 'ogn-052-298';
function piece(code = basic, ownerId = 'a', extra = {}) {
  const d = g.cardDef(code);
  return {
    iid: crypto.randomUUID(),
    code,
    name: d.name,
    ownerId,
    damage: 0,
    exhausted: false,
    stunned: false,
    buffT: 0,
    shieldT: 0,
    tankT: false,
    assaultT: 0,
    cantMove: false,
    ...extra,
  };
}
function table(code) {
  const d = g.cardDef(code),
    s = g.buildGame(
      ['a', 'b'].map((userId) => ({ userId, name: userId, deckCards: Array(40).fill(g.cardDef(basic)) })),
    );
  Object.assign(s, { status: 'playing', turn: 3, phase: 'main', activePlayer: 'a', firstPlayerId: 'a' });
  s.battlefields.forEach((b, i) => (b.code = 'test-' + i));
  const p = s.players.a,
    o = s.players.b,
    f = s.battlefields[0],
    c = piece(code);
  p.hand = [c];
  p.runesBoard = Array.from({ length: 18 }, () => ({
    iid: crypto.randomUUID(),
    domain: d.domains[0] || 'Calm',
    exhausted: false,
  }));
  const play = (target, bf = null) => assert.equal(g.playCard(s, 'a', c.iid, bf, target?.iid), null, code);
  const cast = (target) => {
    play(target);
    for (const id of [...s.awaiting]) assert.equal(g.passPriority(s, id), null);
    assert.equal(s.chain.length, 0);
  };
  return { s, p, o, c, f, play, cast };
}
const outcomes = new Set();
const errors = [];
function test(code, run) {
  try {
    run(table(code));
    outcomes.add(code);
  } catch (e) {
    errors.push([code, e.message.slice(0, 110)]);
  }
}
for (const [code, n, field] of [
  ['ogn-009-298', 3, true],
  ['ogn-029-298', 3, false],
  ['ogn-085-298', 6, true],
  ['ogn-248-298', 2, false],
  ['ogs-003-024', 2, true],
  ['ogs-022-024', 8, false],
  ['rad-059-167', 10, false],
]) {
  test(code, ({ s, p, o, f, c, cast }) => {
    const u = piece(basic, 'b', { mightSetT: 20 });
    o.base.push(u);
    if (field) {
      const prior = structuredClone(s);
      assert.ok(g.playCard(s, 'a', c.iid, null, u.iid));
      assert.deepEqual(s, prior);
      f.units.push(o.base.pop());
    }
    cast(u);
    assert.equal(u.damage, n);
    assert.equal(p.hand.length, n === 10 ? 2 : 0);
  });
}
for (const [code, n] of [
  ['sfd-087-221', 3],
  ['ogn-114-298', 4],
  ['ven-056-166', 2],
]) {
  test(code, ({ p, cast }) => {
    cast();
    assert.equal(p.hand.length, n);
    assert.equal(p.mainDeck.length, 40 - n);
  });
}
for (const [code, stat, n] of [
  ['sfd-097-221', 'buffT', 5],
  ['ogn-154-298', 'buffT', 7],
  ['ogn-004-298', 'assaultT', 3],
  ['ogn-050-298', 'stunned', true],
]) {
  test(code, ({ s, p, cast }) => {
    const u = piece();
    p.base.push(u);
    cast(u);
    assert.equal(u[stat], n);
    assert.equal(g.endTurn(s, 'a'), null);
    assert.equal(u[stat], stat === 'stunned' ? false : 0);
  });
}
for (const code of ['ogn-229-298', 'ogs-012-024']) {
  test(code, ({ s, c, o, f, cast }) => {
    const u = piece(basic, 'b');
    o.base.push(u);
    if (code === 'ogs-012-024') {
      assert.ok(g.playCard(s, 'a', c.iid, null, u.iid));
      f.units.push(o.base.pop());
    }
    cast(u);
    assert.equal(f.units.length + o.base.length, 0);
    assert.equal(o.trash[0].code, basic);
  });
}
test('ven-051-166', ({ p, cast }) => {
  cast();
  assert.deepEqual(
    p.base.map((u) => [u.code, u.tokenMight]),
    [['token-mech', 3]],
  );
});
test('rad-079-167', ({ p, o, f, cast }) => {
  const a = piece(basic, 'a', { mightSetT: 10 }),
    b = piece(basic, 'b', { mightSetT: 10 }),
    onField = piece();
  p.base.push(a);
  o.base.push(b);
  f.units.push(onField);
  cast();
  assert.deepEqual([a.damage, b.damage, onField.damage], [3, 3, 0]);
});
test('unl-180-219', ({ p, o, f, cast }) => {
  const gear = piece('rad-002-167');
  p.base.push(gear, piece());
  f.units.push(piece(basic, 'b'));
  cast();
  assert.deepEqual(p.base, [gear]);
  assert.equal(f.units.length, 0);
  assert.equal(o.trash.length, 1);
});
test('ogn-064-298', ({ s, o, p, cast }) => {
  s.chain.push({ code: 'ogn-114-298', ownerId: 'b', name: 'prior', id: 'prior', fx: [{ k: 'draw', n: 4 }] });
  s.awaiting = ['a'];
  cast();
  assert.equal(o.trash[0].code, 'ogn-114-298');
  assert.equal(o.hand.length, 0);
  assert.equal(p.trash.length, 1);
});
for (const code of ['ogn-087-298', 'ogn-038-298', 'unl-040-219', 'sfd-027-221', 'rad-099-167']) {
  test(code, ({ p, o, c, f, play, s }) => {
    if (code === 'ogn-038-298') p.base.push(piece(basic, 'a', { mightSetT: 6 }));
    if (code === 'unl-040-219') p.xp = 6;
    play();
    if (code === 'sfd-027-221') {
      assert.equal(c.exhausted, false);
      p.base = [];
      f.units = [c];
      f.controllerId = 'a';
      g.beginTurn(s);
      assert.equal(p.hand.length, 3);
    } else assert.equal(p.hand.length, code === 'ogn-038-298' ? 2 : 1);
    assert.equal(o.hand.length, code === 'rad-099-167' ? 1 : 0);
  });
}
for (const code of ['ogn-096-298', 'sfd-167-221', 'unl-172-219', 'unl-172a-219']) {
  test(code, ({ s, f, p, c }) => {
    c.mightSetT = 5;
    f.units = [c, piece(basic, 'b', { mightSetT: 20 })];
    p.hand = [];
    g.resolveCombat(s, 0, 'b');
    assert.equal(p.trash[0].code, code);
    assert.equal(p.hand.length, code === 'sfd-167-221' ? 2 : 1);
  });
}
for (const code of ['ogn-280-298', 'rad-160-167', 'sfd-217-221']) {
  test(code, ({ s, p, f }) => {
    p.hand = [];
    f.code = code;
    if (code === 'sfd-217-221') {
      const u = piece();
      p.base = [u];
      s.battlefields[1].controllerId = 'a';
      s.battlefields[1].units = [piece()];
      assert.equal(g.moveUnit(s, 'a', u.iid, 0), null);
      assert.equal(p.hand.length, 1);
    } else {
      f.units = [piece()];
      f.controllerId = 'a';
      p.runeDeck = [];
      g.beginTurn(s);
      assert.equal(p.score, code === 'rad-160-167' ? 2 : 1);
      assert.equal(p.hand.length, code === 'ogn-280-298' ? 2 : 1);
    }
  });
}
for (const code of ['sfd-185-221', 'sfd-242-221']) {
  test(code, ({ s, p, f }) => {
    p.legendCode = code;
    p.hand = [];
    f.units = [piece(basic, 'a', { mightSetT: 20 }), piece(basic, 'b')];
    g.resolveCombat(s, 0, 'a');
    assert.equal(p.hand.length, 1);
  });
}
test('sfd-091-221', ({ s, p, c, play }) => {
  play();
  const q = s.decisions[0];
  assert.equal(q.who, 'a');
  assert.equal(g.decide(s, 'a', q.key, ['buff']), null);
  assert.equal(c.buff, true);
  assert.equal(p.hand.length, 0);
  const again = table(c.code);
  again.play();
  const other = again.s.decisions[0];
  assert.equal(g.decide(again.s, 'a', other.key, ['draw']), null);
  assert.equal(again.p.hand.length, 1);
});
test('ogn-066-298', ({ s, p, c, f }) => {
  p.score = 6;
  p.hand = [];
  f.units = [c];
  f.controllerId = 'a';
  const runes = p.runeDeck.length;
  g.beginTurn(s);
  assert.equal(s.winnerId, 'a');
  assert.equal(p.hand.length, 0);
  assert.equal(p.runeDeck.length, runes);
  assert.equal(s.status, 'gameover');
});
const keywords = [
  'rad-088-167',
  'ven-118-166',
  'unl-036-219',
  'unl-099-219',
  'unl-100-219',
  'unl-225-219',
  'sfd-156-221',
  'ogn-052-298',
  'ogn-054-298',
  'ogn-210-298',
  'ogn-215-298',
  'ogs-005-024',
  'ogs-007-024',
];
for (const code of keywords)
  test(code, ({ s, p, c, f }) => {
    const d = g.cardDef(code),
      v = d.might;
    const expected = (key) => {
      const match = d.ability.match(new RegExp('\\[' + key + '(?: (\\d+))?\\]'));
      return match ? Number(match[1] || 1) : 0;
    };
    const attack = g.combat([c], 'a', g.cardDef),
      defend = g.combat([c], 'b', g.cardDef);
    assert.equal(attack.atkMight, v + expected('Assault'));
    assert.equal(defend.defMight, v + expected('Shield'));
    if (expected('Tank')) {
      const other = piece(basic, 'a', { mightSetT: 20 });
      c.mightSetT = 10;
      f.units = [other, c, piece(basic, 'b', { mightSetT: 1 })];
      g.resolveCombat(s, 0, 'b');
      assert(s.impacts.some((i) => i.iid === c.iid && i.delta === -1));
      assert(!s.impacts.some((i) => i.iid === other.iid && i.delta < 0));
    }
    if (expected('Hunt')) {
      p.hand = [];
      p.base = [c];
      assert.equal(g.moveUnit(s, 'a', c.iid, 0), null);
      assert.equal(p.xp, 3);
      g.beginTurn(s);
      assert.equal(p.xp, 6);
    }
  });
if (errors.length) {
  console.error(errors);
  process.exitCode = 1;
}
console.log('Outcome assertions passed for', outcomes.size, 'entries');
assert.deepEqual([...outcomes].sort(), Object.keys(g.reviewed).sort());
for (const level of ['easy', 'normal', 'hard']) {
  const s = g.buildGame([
    { userId: 'a', name: 'Human', deckCards: g.botDeckCards() },
    { userId: g.BOT_ID, name: 'Bot', deckCards: g.botDeckCards(level) },
  ]);
  const p = s.players.a,
    champ = p.mainDeck.find((u) => u.name === 'Shen');
  assert.equal(g.takeChampion(s, 'a', champ.code), null);
  assert.equal(g.readyUp(s, 'a'), null);
  for (let i = 0; i < 600 && s.status !== 'gameover'; i++) {
    if (g.botStep(s, level)) continue;
    const choice = s.decisions?.[0];
    if (choice)
      assert.equal(
        g.decide(
          s,
          'a',
          choice.key,
          choice.options.slice(0, choice.count).map((x) => x.id),
        ),
        null,
      );
    else if (s.awaiting.length || s.showdown) assert.equal(g.passPriority(s, 'a'), null);
    else assert.equal(g.endTurn(s, 'a'), null);
  }
  assert.equal(s.winnerId, g.BOT_ID, level);
  assert(s.players[g.BOT_ID].score >= 8);
  const finished = structuredClone(s);
  assert.ok(g.endTurn(s, s.activePlayer));
  assert.deepEqual(s, finished);
}
console.log('PASS: all three bot difficulties finish against a passing player');
