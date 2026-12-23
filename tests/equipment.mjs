import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { table, g, piece } from './fixture.mjs';
const db = JSON.parse(readFileSync('data/cards.json'));
const code = (name) => db.find((c) => c.name === name && c.type === 'Gear').code;
function setup(name = 'Pendulum Blade') {
  const t = table(code(name)),
    u = piece();
  t.p.hand = [];
  t.p.base.push(t.c);
  t.f.units.push(u);
  return { ...t, u };
}
function resolve(s) {
  for (const id of [...s.awaiting]) assert.equal(g.passPriority(s, id), null);
}
function attach({ s, c, u }, selected = []) {
  assert.equal(g.equip(s, 'a', c.iid, u.iid, selected), null, c.name);
  assert(!c.attached);
  resolve(s);
  assert.equal(c.attached, u.iid);
}
const equipment = db.filter((x) => x.type === 'Gear' && /\bEquip\b/.test(x.ability));
assert.equal(equipment.length, 43);
for (const def of equipment) {
  const t = setup(def.name),
    { s, c, f, p, u } = t,
    extra = piece();
  p.base.push(extra);
  p.xp = 1;
  p.trash = [piece(), piece()];
  const cost =
    def.name === 'Last Rites'
      ? p.trash.map((x) => x.iid)
      : def.name === 'Blade of the Ruined King'
        ? [extra.iid]
        : [];
  const before = g.effectiveMight(u, false);
  attach(t, cost);
  assert(f.units.includes(c) && !p.base.includes(c));
  assert.equal(
    g.effectiveMight(u, false),
    before + (def.might || 0) + (def.name === 'Brutalizer' ? 2 : 0),
    def.name,
  );
  assert.equal(
    g.combat(f.units, 'a', g.cardDef).atkMight,
    (def.name === 'Serrated Dirk' ? 2 : 0) +
      before +
      (def.might || 0) +
      (def.name === 'Brutalizer' ? 2 : 0),
  );
  assert(g.equip(s, 'a', c.iid, u.iid));
  if (def.name === "Shepherd's Heirloom") assert.equal(p.xp, 0);
  if (def.name === 'Last Rites') assert.equal(p.trash.length, 0);
  if (def.name === 'Blade of the Ruined King') assert(!p.base.includes(extra));
}
{
  const t = setup(),
    { s, p, u, c, f } = t;
  p.runesBoard[0].domain = 'Calm';
  const enemy = piece(undefined, 'b');
  f.units.push(enemy);
  const start = structuredClone(s);
  assert(g.equip(s, 'a', c.iid, enemy.iid));
  assert(g.equip(s, 'b', c.iid, u.iid));
  assert(g.equip(s, 'a', c.iid, c.iid));
  assert.deepEqual(s, start);
  p.runesBoard = [p.runesBoard[0]];
  assert(g.equip(s, 'a', c.iid, u.iid));
  assert.equal(p.runesBoard.length, 1);
  p.runesBoard[0].domain = 'Fury';
  attach(t);
  assert.equal(p.runesBoard.length, 0);
  const second = piece(code('Long Sword'));
  p.base.push(second);
  p.runesBoard.push({ iid: 'extra', domain: 'Fury', exhausted: false });
  attach({ ...t, c: second });
  assert.equal(u.equipmentMight, 3);
  assert.equal(g.moveUnit(s, 'a', u.iid, null), null);
  assert([u, c, second].every((x) => p.base.includes(x) && !f.units.includes(x)));
  u.exhausted = false;
  assert.equal(g.moveUnit(s, 'a', u.iid, 1), null);
  assert([u, c, second].every((x) => s.battlefields[1].units.includes(x)));
  assert(g.moveUnit(s, 'a', c.iid, null));
}
for (const name of [
  'Frigid Jewel',
  'Sprite Fountain',
  "Shepherd's Heirloom",
  'Last Rites',
  'Blade of the Ruined King',
]) {
  const { s, c, u } = setup(name);
  const before = structuredClone(s);
  assert(g.equip(s, 'a', c.iid, u.iid));
  assert.deepEqual(s, before);
}
{
  const t = setup('Blade of the Exile');
  t.p.runesBoard = [];
  attach(t, [t.u.iid]);
  assert(t.u.exhausted);
}
{
  const t = setup('Hextech Gauntlets');
  const { p, u } = t;
  p.runesBoard.forEach((r) => (r.domain = 'Mind'));
  attach(t);
  assert.equal(p.runesBoard.length, 17);
  assert.equal(u.equipmentMight, 3);
}
{
  const { s, c, f, play, p } = table(code("Protector's Shield")),
    u = piece();
  f.units.push(u);
  play();
  const q = s.decisions[0];
  assert.equal(g.decide(s, 'a', q.key, [u.iid]), null);
  assert(!c.attached);
  resolve(s);
  assert.equal(u.equipmentMight, 1);
  assert(f.units.includes(c) && !p.base.includes(c));
}
for (const spell of ['unl-180-219', 'ogn-022-298', 'ogn-172-298']) {
  const t = setup(),
    { s, c, u, p, f } = t;
  attach(t);
  const x = piece(spell);
  p.hand = [x];
  p.runesBoard.forEach((r) => (r.domain = g.cardDef(spell).domains[0]));
  assert.equal(g.playCard(s, 'a', x.iid, null, spell === 'ogn-172-298' ? u.iid : null), null);
  resolve(s);
  assert(!c.attached && !u.equipmentMight);
  if (spell === 'ogn-022-298') {
    assert(p.trash.some((x) => x.code === c.code));
    assert(f.units.includes(u));
  } else {
    assert(p.base.includes(c));
    assert(!f.units.includes(u));
  }
}
{
  const t = setup(),
    { s, c, u, p, f } = t;
  assert.equal(g.equip(s, 'a', c.iid, u.iid), null);
  f.units = [];
  resolve(s);
  assert(!c.attached && p.base.includes(c));
}
console.log(
  'PASS: all 43 Equip prices, target restrictions, movement, Quick-Draw, stacked Might and removal',
);

{
  const t = setup('Hand Hammer'),
    { s, p, c, u, f } = t;
  p.base.push(u);
  f.units = [];
  attach(t);
  assert(p.base.includes(c));
  assert.equal(g.moveUnit(s, 'a', u.iid, 0), null);
  assert(f.units.includes(c));
  u.exhausted = false;
  u.ganking = true;
  assert.equal(g.moveUnit(s, 'a', u.iid, 1), null);
  assert(!f.units.includes(c) && s.battlefields[1].units.includes(c));
  const enemy = piece(undefined, 'b', { buffT: 1 });
  s.battlefields[1].units.push(enemy);
  g.resolveCombat(s, 1, 'a');
  assert(!c.attached && p.base.includes(c));
  assert(p.trash.some((x) => x.code === u.code));
}
{
  const t = setup('Hand Hammer'),
    { s, p, c, u, f } = t;
  attach(t);
  u.damage = 2;
  const spell = piece('ogn-022-298');
  p.hand.push(spell);
  p.runesBoard.forEach((r) => (r.domain = g.cardDef(spell.code).domains[0]));
  assert.equal(g.playCard(s, 'a', spell.iid, null), null);
  resolve(s);
  assert(!f.units.includes(u) && !f.units.includes(c));
  assert(p.trash.some((x) => x.code === u.code));
}
console.log('PASS: base Equip, Ganking, combat death and lethal damage after gear removal');
{
  const t = setup();
  const { s, c, u, p } = t;
  for (const lock of [
    { phase: 'ending' },
    { showdown: { bfIdx: 0 } },
    { decisions: [{}] },
    { chain: [{}] },
    { activePlayer: 'b' },
  ]) {
    const blocked = { ...s, ...lock };
    const before = structuredClone(blocked);
    assert(g.equip(blocked, 'a', c.iid, u.iid));
    assert.deepEqual(blocked, before);
  }
  const counter = piece('ogn-045-298');
  p.hand.push(counter);
  assert.equal(g.equip(s, 'a', c.iid, u.iid), null);
  assert.match(g.playCard(s, 'a', counter.iid, null), /no spell/);
  resolve(s);
  assert.equal(c.attached, u.iid);
}
