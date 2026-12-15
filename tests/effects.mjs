import assert from 'node:assert/strict';
import { g, table, piece, basic } from './fixture.mjs';
import { readFileSync } from 'node:fs';
const cards = JSON.parse(readFileSync('data/cards.json'));
let passed = 0,
  failed = 0;
function test(code, name, fn) {
  try {
    fn(table(code));
    passed++;
  } catch (e) {
    failed++;
    console.error(
      code,
      name,
      e.message.slice(0, 150),
      e.stack.split('\n').find((x) => x.includes('effects.mjs')),
    );
  }
}
function choose(s, u) {
  const q = s.decisions[0];
  assert.equal(g.decide(s, q.who, q.key, [u.iid]), null);
}
function reject(s, act) {
  const before = structuredClone(s);
  assert.ok(act());
  assert.deepEqual(s, before);
}
function response(s, code = 'unl-110-219') {
  s.chain = [{ id: 'prior', code, ownerId: 'b', name: 'prior', fx: [] }];
  s.awaiting = ['a'];
  s.spellsPlayed.b = 1;
}
function put(s, p, code, field = null, target) {
  const x = piece(code);
  p.hand.push(x);
  assert.equal(g.playCard(s, 'a', x.iid, field, target?.iid), null, code);
  return x;
}
for (const [n, domain] of Object.entries({
  '006': 'Fury',
  '009': 'Fury',
  '022': 'Fury',
  '041': 'Calm',
  104: 'Chaos',
  123: 'Order',
  134: 'Order',
})) {
  const code = 'rad-' + n + '-167';
  for (const matching of [false, true])
    test(code, 'printed cost ' + matching, ({ s, p, c, f }) => {
      const d = g.cardDef(code);
      assert.deepEqual(d.domains, [domain]);
      assert.equal(d.power, n === '041' ? 2 : 1);
      f.units = [piece()];
      if (n === '041') response(s);
      for (const r of p.runesBoard) r.domain = matching ? domain : 'Body';
      const act = () => g.playCard(s, 'a', c.iid, d.needBf ? 0 : null, d.needUnit ? f.units[0].iid : null);
      if (!matching) reject(s, act);
      else {
        assert.equal(act(), null);
        assert.equal(p.runesBoard.length, 18 - d.power);
      }
    });
}
for (const [code, { scenario: k }] of Object.entries(g.effectChecks)) {
  test(code, k, ({ s, p, o, f, c, play, cast }) => {
    const d = g.cardDef(code),
      u = piece(basic, 'a', { mightSetT: 10 }),
      v = piece(basic, 'b', { mightSetT: 15 });
    const gold = (n) => assert.equal(p.base.filter((x) => x.code === 'token-gold' && x.exhausted).length, n);
    const die = (x, ally = false) => {
      f.units = [x, ...(ally ? [piece()] : []), v];
      g.resolveCombat(s, 0, 'b');
    };
    const go = (x, dest = 0) => assert.equal(g.moveUnit(s, 'a', x.iid, dest), null);
    const fight = (arr, id = 'a') => g.combat(arr, id, g.cardDef, f.code, s.players);
    if (d.type === 'Legend') p.legendCode = code;
    if (d.type === 'Battlefield') f.code = code;
    switch (k) {
      case 'ignoreTank': {
        const tank = piece('ogn-137-298', 'b', { mightSetT: 12 });
        const first = piece(basic, 'b', { mightSetT: 1 });
        c.mightSetT = 2;
        f.units = [c, first, tank];
        g.resolveCombat(s, 0, 'a');
        assert.equal(o.trash[0].code, basic);
        assert.ok(f.units.includes(tank));
        break;
      }
      case 'bonusDamage': {
        f.units = [v];
        const b = table('ogn-024-298');
        b.f.code = code;
        b.f.units = [v];
        b.cast(v);
        assert.equal(v.damage, 5);
        break;
      }
      case 'readyToken': {
        p.base = [c];
        put(s, p, 'ogn-211-298');
        const recruit = p.base.find((x) => x.code === 'token-recruit');
        assert.equal(recruit.exhausted, false);
        break;
      }
      case 'power': {
        const cost =
          cards.find(
            (x) =>
              x.type === 'Unit' &&
              x.power === 1 &&
              x.domains.length === 1 &&
              x.domains[0] === d.domains[0] &&
              !x.ability,
          ) ||
          cards.find(
            (x) =>
              x.type === 'Unit' && x.power === 1 && x.domains.length === 1 && x.domains[0] === d.domains[0],
          );
        play();
        assert.equal(c.exhausted, false);
        const n = p.runesBoard.length;
        put(s, p, cost.code);
        assert.equal(c.exhausted, true);
        assert.equal(p.runesBoard.length, n);
        break;
      }
      case 'energy':
      case 'spellEnergy':
      case 'legion':
      case 'showdown': {
        const spell = k === 'showdown' || k === 'spellEnergy';
        p.hand = [];
        if (d.type !== 'Legend') p.base = [c];
        p.runesBoard.length = k === 'spellEnergy' ? 0 : 1;
        const x = piece(spell ? 'ogn-058-298' : basic);
        p.hand = [x];
        o.base = [v];
        const act = () => g.playCard(s, 'a', x.iid, null, v.iid);
        if (k === 'legion') {
          reject(s, act);
          p.played = 1;
        }
        if (k === 'showdown') {
          reject(s, act);
          s.showdown = { bfIdx: 0, focusId: 'a', starterId: 'b', passed: 0 };
        }
        assert.equal(act(), null);
        assert.equal(d.type === 'Legend' ? p.legendExhausted : c.exhausted, true);
        break;
      }
      case 'buff':
      case 'gank':
      case 'tank':
      case 'recruit': {
        p.base = [u];
        o.base = [v];
        if (k === 'tank' || k === 'buff') reject(s, () => g.legendAbility(s, 'a', v.iid));
        assert.equal(g.legendAbility(s, 'a', u.iid), null);
        assert.ok(p.legendExhausted);
        assert.equal(p.runesBoard.filter((r) => r.exhausted).length, Number(['buff', 'recruit'].includes(k)));
        if (k === 'recruit') assert.equal(p.base[1].code, 'token-recruit');
        else assert.ok(u[{ buff: 'buff', tank: 'tankT', gank: 'ganking' }[k]]);
        reject(s, () => g.legendAbility(s, 'a', u.iid));
        break;
      }
      case 'playBonus': {
        const x = put(s, p, basic);
        choose(s, x);
        assert.equal(x.buffT, 1);
        break;
      }
      case 'controlled': {
        f.controllerId = 'a';
        f.units = [u];
        assert.ok(!put(s, p, basic, 0).exhausted);
        assert.ok(put(s, p, basic).exhausted);
        break;
      }
      case 'goldEntry':
        play();
        gold(4);
        break;
      case 'goldConquer':
      case 'goldMove':
        p.hand = [];
        p.base = [c];
        go(c);
        gold(1);
        break;
      case 'goldHold':
        f.controllerId = 'a';
        f.units = [c];
        g.beginTurn(s);
        gold(2);
        break;
      case 'goldDeath':
        die(c);
        gold(1);
        break;
      case 'deathAlone':
      case 'deathTogether':
        p.hand = [];
        die(c, k === 'deathTogether');
        assert.equal(p.hand.length, 1);
        break;
      case 'deathChannel':
      case 'enterChannel': {
        const n = p.runesBoard.length;
        if (k === 'deathChannel') die(c);
        else play();
        assert.equal(p.runesBoard.length, n + 1);
        assert.ok(p.runesBoard.at(-1).exhausted);
        break;
      }
      case 'deathRecruit':
        die(c);
        assert.equal(p.base.filter((x) => x.code === 'token-recruit' && x.exhausted).length, 3);
        break;
      case 'deathHit':
        o.base = [piece(basic, 'b', { mightSetT: 10 })];
        die(c);
        choose(s, o.base[0]);
        assert.equal(o.base[0].damage, 4);
        break;
      case 'deathXp':
      case 'firstDeath':
        p.hand = [];
        p.base = [c];
        die(piece());
        die(piece());
        assert.equal(k === 'deathXp' ? p.xp : p.hand.length, k === 'deathXp' ? 2 : 1);
        break;
      case 'readyDeath':
        die(piece());
        play();
        assert.equal(c.exhausted, false);
        break;
      case 'readyXp':
        p.xp = 3;
        play();
        assert.equal(c.exhausted, false);
        break;
      case 'xp':
        play(undefined, 0);
        assert.equal(p.xp, 3);
        break;
      case 'legionBuff':
        p.played = 1;
        play();
        assert.equal(c.buff, true);
        break;
      case 'legionDiscount':
      case 'trashDiscount':
        p.runesBoard.length = d.energy - 2;
        reject(s, () => g.playCard(s, 'a', c.iid, null));
        if (k === 'legionDiscount') p.played = 1;
        else p.trash = [piece(), piece()];
        play();
        assert.ok(p.runesBoard.every((x) => x.exhausted));
        break;
      case 'plus':
      case 'stun':
      case 'entryGank':
      case 'ready':
      case 'allyBuff':
      case 'enemyKill': {
        u.exhausted = true;
        p.base = [u];
        o.base = [v];
        play();
        choose(s, k === 'enemyKill' ? v : u);
        if (k === 'enemyKill') assert.equal(o.trash[0].code, basic);
        else
          assert.equal(
            u[
              { plus: 'buffT', stun: 'stunned', entryGank: 'ganking', ready: 'exhausted', allyBuff: 'buff' }[
                k
              ]
            ],
            k === 'plus' ? 3 : k !== 'ready',
          );
        break;
      }
      case 'returnUnit':
      case 'returnSpell': {
        const x = piece(k === 'returnUnit' ? basic : 'ogn-058-298');
        p.trash = [x];
        play();
        choose(s, x);
        assert.equal(p.trash.length, 0);
        assert.equal(p.hand[0].code, x.code);
        break;
      }
      case 'entryWave':
      case 'fieldWave':
        f.units = [u, v];
        o.base = [piece(basic, 'b')];
        if (k === 'entryWave') play();
        else cast();
        assert.equal(v.damage, k === 'entryWave' ? 3 : 1);
        assert.equal(u.damage, v.damage);
        assert.equal(o.base[0].damage, 0);
        break;
      case 'allyPower':
      case 'allyPermanent':
        p.base = [c];
        put(s, p, basic);
        assert.equal(k === 'allyPower' ? c.buffT : c.buff, k === 'allyPower' ? 2 : true);
        break;
      case 'gearReady':
        p.base = [c];
        c.exhausted = true;
        put(s, p, 'ogn-098-298');
        assert.equal(c.exhausted, false);
        break;
      case 'spellBuff':
      case 'targetDraw':
      case 'costDraw':
        p.base = [c];
        p.hand = [];
        if (k === 'costDraw') {
          p.runesBoard.forEach((r) => (r.domain = 'Order'));
          put(s, p, 'rad-134-167');
        } else put(s, p, 'ogn-058-298', null, c);
        assert.equal(k === 'spellBuff' ? c.buffT : p.hand.length, 1);
        break;
      case 'conquerDraw':
        p.hand = [];
        f.units = [piece(), piece(), piece()];
        p.base = [u];
        go(u);
        assert.equal(p.hand.length, 2);
        break;
      case 'holdRecruit':
      case 'holdBuff':
      case 'holdWin':
        f.controllerId = 'a';
        f.units = [u];
        if (k === 'holdWin') f.units.push(...Array.from({ length: 6 }, () => piece()));
        g.beginTurn(s);
        if (k === 'holdWin') assert.equal(s.winnerId, 'a');
        else if (k === 'holdRecruit') assert.equal(p.base[0].code, 'token-recruit');
        else {
          choose(s, u);
          assert.equal(u.buff, true);
        }
        break;
      case 'forbidden':
        p.hand = [u];
        reject(s, () => g.playCard(s, 'a', u.iid, 0));
        break;
      case 'conquerOnly':
        reject(s, () => g.playCard(s, 'a', c.iid, 0));
        p.base = [u];
        go(u);
        play(undefined, 0);
        assert.ok(f.units.includes(c));
        break;
      case 'home':
        if (code === 'sfd-014-221') p.base = [c];
        f.units = [code === 'unl-111-219' ? c : u];
        reject(s, () => g.moveUnit(s, 'a', f.units[0].iid, null));
        break;
      case 'cross': {
        const x = d.type === 'Battlefield' ? u : c;
        if (code === 'ogn-125-298') c.buff = true;
        f.units = [x];
        go(x, 1);
        assert.ok(s.battlefields[1].units.includes(x));
        break;
      }
      case 'moveDraw':
      case 'moveRecruit':
        p.hand = [];
        p.base = [c];
        go(c);
        if (k === 'moveDraw') assert.equal(p.hand.length, 1);
        else assert.equal(f.units[1].code, 'token-recruit');
        break;
      case 'moveBonus':
        f.units = [u];
        go(u, null);
        assert.equal(u.buffT, 1);
        break;
      case 'stunAttack':
      case 'damageAttack':
      case 'waveAttack':
      case 'killAttack': {
        f.units = [v];
        p.hand = [];
        p.base = [c];
        if (k === 'killAttack') v.damage = 1;
        go(c);
        if (k === 'killAttack') assert.equal(o.trash.length, 1);
        else if (k === 'waveAttack') assert.equal(v.damage, 3);
        else {
          choose(s, v);
          assert.equal(k === 'damageAttack' ? v.damage : v.stunned, k === 'damageAttack' ? 1 : true);
        }
        break;
      }
      case 'combat': {
        c.mightSetT = 5;
        const n = (list, x, def = false) => fight(list, def ? 'b' : 'a').strength(x, def);
        switch (code) {
          case 'ogn-055-298':
            assert.equal(n([c, v], c), 7);
            assert.equal(n([c, u, v], c), 5);
            break;
          case 'ogn-065-298':
            c.buff = true;
            assert.equal(n([c, v], c), 7);
            break;
          case 'ogn-015-298':
          case 'ogs-013-024':
          case 'rad-002-167':
            assert.equal(n([c, u, v], u), 11);
            if (d.type === 'Unit') assert.equal(n([c, u, v], c), 5);
            break;
          case 'sfd-159-221':
          case 'unl-154-219':
            assert.equal(n([c, u, v], c), code.startsWith('sfd') ? 6 : 7);
            break;
          case 'ogn-240-298':
          case 'ogn-240a-298':
            u.buff = true;
            assert.equal(n([u, c, v], c), 6);
            break;
          case 'ogn-294-298':
            assert.equal(n([u, v], u), 11);
            break;
          case 'unl-210-219':
            assert.equal(n([u, v], u, true), 9);
            break;
          case 'ven-159-166':
            u.tankT = true;
            assert.equal(n([u, v], u), 11);
            break;
          case 'unl-208-219':
            u.temporary = true;
            assert.equal(n([u, v], u, true), 12);
            break;
          case 'ogs-019-024':
            assert.equal(n([u, v], u, true), 13);
            break;
          case 'rad-077-167':
            play();
            assert.equal(c.exhausted, false);
            assert.equal(n([c, v], c, true), 8);
            break;
          default:
            assert.fail(code);
        }
        break;
      }
      case 'blast':
        f.units = [v];
        cast(v);
        assert.equal(v.damage, 4);
        assert.equal(p.hand.length, 1);
        break;
      case 'boost':
        p.base = [u];
        cast(u);
        assert.equal(u.buffT, 2);
        assert.equal(p.hand.length, 1);
        break;
      case 'counter':
        response(s, 'ogn-058-298');
        reject(s, () => g.playCard(s, 'a', c.iid, null));
        response(s);
        cast();
        assert.equal(o.trash[0].code, 'unl-110-219');
        break;
      case 'anthem':
        p.base = [u];
        u.exhausted = true;
        o.base = [v];
        cast();
        assert.equal(u.buffT, 3);
        assert.equal(u.exhausted, false);
        assert.equal(v.buffT, 0);
        break;
      case 'channel': {
        const len = p.runeDeck.length;
        cast();
        assert.equal(p.runeDeck.length, len - 1);
        assert.ok(p.runesBoard.at(-1).exhausted);
        const b = table(code);
        b.p.runeDeck = [];
        b.cast();
        assert.equal(b.p.hand.length, 1);
        break;
      }
      case 'entrySpell':
        cast();
        assert.equal(p.hand.length, 1);
        assert.equal(put(s, p, basic).exhausted, false);
        break;
      default:
        assert.fail(k);
    }
  });
}
test('rad-041-167', 'one matching source cannot pay twice', ({ p, s, c }) => {
  response(s);
  p.runesBoard.forEach((x) => (x.domain = 'Body'));
  p.base = [piece('ogn-081-298')];
  reject(s, () => g.playCard(s, 'a', c.iid, null));
  p.base.push({ ...piece(), code: 'token-gold' });
  assert.equal(g.playCard(s, 'a', c.iid, null), null);
  assert.equal(p.base.length, 1);
  assert.ok(p.base[0].exhausted);
});
test('ogn-125-298', 'requires buff', ({ s, c, f }) => {
  f.units = [c];
  reject(s, () => g.moveUnit(s, 'a', c.iid, 1));
});
test('ogs-009-024', 'enters ready', ({ c, play }) => {
  play();
  assert.ok(!c.exhausted);
});
test('ogs-014-024', 'cannot pay for a unit', ({ s, c, p }) => {
  p.runesBoard = [];
  p.base = [c];
  const x = piece();
  p.hand = [x];
  reject(s, () => g.playCard(s, 'a', x.iid, null));
});
test('unl-151-219', 'below threshold', ({ p, c, play }) => {
  p.xp = 2;
  play();
  assert.ok(c.exhausted);
});
test('unl-008-219', 'no prior death', ({ c, play }) => {
  play();
  assert.ok(c.exhausted);
});
test('ogn-217-298', 'first play', ({ c, play }) => {
  play();
  assert.ok(!c.buff);
});
test('ogn-159-298', 'enters ready', ({ c, play }) => {
  play();
  assert.ok(!c.exhausted);
});
test('ven-147-166', 'focus required', ({ s, p, c, f }) => {
  p.legendCode = c.code;
  const x = piece();
  f.units = [x];
  s.showdown = { bfIdx: 0, starterId: 'b', focusId: 'b', passed: 1 };
  reject(s, () => g.legendAbility(s, 'a', x.iid));
  s.showdown.focusId = 'a';
  assert.equal(g.legendAbility(s, 'a', x.iid), null);
  assert.ok(x.tankT);
  assert.equal(s.showdown.passed, 0);
});
test('sfd-048-221', 'stopped move has no draw', ({ s, f, p, c }) => {
  p.hand = [];
  f.code = 'ogn-295-298';
  f.units = [c];
  reject(s, () => g.moveUnit(s, 'a', c.iid, null));
});
test('ogn-293-298', 'six units do not win', ({ s, f, c }) => {
  f.code = c.code;
  f.units = Array.from({ length: 6 }, () => piece());
  f.controllerId = 'a';
  g.beginTurn(s);
  assert.equal(s.status, 'playing');
});
test('ogn-024-298', 'base target rejected', ({ s, p, c }) => {
  p.base = [piece()];
  reject(s, () => g.playCard(s, 'a', c.iid, null, p.base[0].iid));
});
console.log({ passed, failed });
if (failed || passed < 149) process.exitCode = 1;
