import { g, piece, table } from './fixture.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const cards = JSON.parse(readFileSync('data/cards.json'));
function resolve(s) {
  assert.equal(s.awaiting.length, 2);
  for (const id of [...s.awaiting]) assert.equal(g.passPriority(s, id), null);
}
function choose(s, ...ids) {
  const q = s.decisions[0];
  assert(q);
  assert.equal(g.decide(s, q.who, q.key, ids), null);
}
function equipped(code, base = false) {
  const t = table(code),
    { s, p, c, f } = t;
  const u = piece();
  p.hand = [];
  p.base.push(c);
  (base ? p.base : f.units).push(u);
  assert.equal(g.equip(s, 'a', c.iid, u.iid), null);
  resolve(s);
  return { ...t, u };
}
for (const def of cards.filter((d) => d.type === 'Unit' && d.ability?.includes('[Weaponmaster]'))) {
  const { s, p, c, play } = table(def.code),
    blade = piece('rad-150-167');
  p.base.push(blade);
  play();
  const q = s.decisions[0];
  assert.equal(q.action, 'weapon', def.code);
  assert.match(q.options[0].label, /Free/);
  assert(g.decide(s, 'b', q.key, [blade.iid]));
  assert(g.decide(s, 'a', q.key, ['fake']));
  choose(s, blade.iid);
  assert(!blade.attached);
  assert(g.decide(s, 'a', q.key, [blade.iid]));
  resolve(s);
  const before = structuredClone(p.runesBoard);
  choose(s, 'pay');
  assert.equal(blade.attached, c.iid);
  assert.deepEqual(p.runesBoard, before);
  if (def.code === 'sfd-119-221') {
    choose(s, 'draw');
    assert.equal(p.hand.length, 1);
  }
}
for (const mode of ['skip', 'lost', 'unpaid', 'transfer']) {
  const { s, p, c, u, f } = equipped('ven-027-166'),
    v = piece('sfd-099-221');
  p.hand.push(v);
  assert.equal(g.playCard(s, 'a', v.iid, null), null);
  const n = p.runesBoard.length;
  if (mode === 'skip') {
    choose(s, 'skip');
    assert.equal(s.chain.length, 0);
  } else {
    choose(s, c.iid);
    if (mode === 'lost') p.base = [];
    if (mode === 'unpaid') p.runesBoard = [];
    resolve(s);
  }
  if (mode === 'transfer') {
    assert.equal(c.attached, u.iid);
    choose(s, 'pay');
    assert.equal(c.attached, v.iid);
    assert.equal(u.equipmentMight, 0);
    assert.equal(v.equipmentMight, 1);
    assert(!f.units.includes(c) && p.base.includes(c));
    assert.equal(p.runesBoard.length, n - 1);
  } else {
    assert.equal(c.attached, u.iid);
    assert.equal(u.equipmentMight, 1);
    assert.equal(p.runesBoard.length, mode === 'unpaid' ? 0 : n);
  }
}
for (const code of ['sfd-150-221', 'sfd-178-221', 'unl-158-219']) {
  const { s, p, c, play } = table('sfd-099-221'),
    item = piece(code),
    sac = piece();
  p.base.push(item, sac);
  p.trash = [piece(), piece()];
  p.xp = 1;
  p.runesBoard.forEach((r) => (r.domain = g.cardDef(code).domains[0]));
  play();
  choose(s, item.iid);
  resolve(s);
  if (code === 'sfd-150-221') {
    choose(s, 'pay');
    choose(s, ...p.trash.map((x) => x.iid));
    assert.equal(p.trash.length, 0);
  } else if (code === 'sfd-178-221') {
    choose(s, sac.iid);
    assert(!p.base.includes(sac));
  } else {
    choose(s, 'pay');
    assert.equal(p.xp, 0);
  }
  assert.equal(item.attached, c.iid);
}
for (const d of cards.filter((d) => d.type === 'Gear' && d.ability?.includes('[Quick-Draw]'))) {
  const { s, p, c, f, play } = table(d.code),
    u = piece();
  f.units.push(u);
  s.showdown = { starterId: 'b', focusId: 'a', passed: 1, bfIdx: 0 };
  play();
  choose(s, u.iid);
  assert.equal(s.chain.at(-1).trigger, 'Quick-Draw');
  const before = structuredClone(p.runesBoard);
  resolve(s);
  assert.equal(c.attached, u.iid);
  assert.equal(s.showdown.focusId, 'b');
  assert.deepEqual(p.runesBoard, before);
}
{
  const { s, p, u, c } = equipped('sfd-051-221');
  const sword = piece('sfd-022-221');
  p.base.push(sword);
  p.runesBoard.forEach((x) => (x.domain = 'Fury'));
  assert.equal(g.equip(s, 'a', sword.iid, u.iid), null);
  resolve(s);
  s.battlefields[0].units.push(piece(undefined, 'b', { buffT: 10 }));
  g.resolveCombat(s, 0, 'a');
  assert(p.base.includes(u) && u.exhausted && !u.damage);
  assert.equal(sword.attached, u.iid);
  assert(p.base.includes(sword));
  assert(p.trash.some((x) => x.code === c.code));
  assert.equal(u.equipmentMight, 2);
}
for (const code of ['sfd-064-221', 'rad-071-167']) {
  const { u } = equipped(code);
  assert.equal(
    g.effectiveMight(u, true) - g.effectiveMight(u, false),
    2 + Number(g.cardDef(u.code).kw.shield || 0),
  );
}
{
  const { u, s, c } = equipped('sfd-133-221');
  assert.equal(g.moveUnit(s, 'a', u.iid, 1), null);
  assert(s.battlefields[1].units.includes(c));
}
for (const code of [
  'ven-011-166',
  'sfd-153-221',
  'unl-096-219',
  'sfd-108-221',
  'sfd-134-221',
  'sfd-016-221',
  'sfd-190-221',
]) {
  const { u, s, p, f } = equipped(code, true);
  const opponent = piece(undefined, 'b');
  if (['sfd-016-221', 'sfd-190-221'].includes(code)) f.units.push(opponent);
  assert.equal(g.moveUnit(s, 'a', u.iid, 0), null);
  if (code === 'ven-011-166') assert.equal(u.buffT, 2);
  if (code === 'sfd-153-221') assert(f.units.some((x) => x.code === 'token-recruit'));
  if (code === 'unl-096-219') assert.equal(p.xp, 1);
  if (code === 'sfd-108-221') assert(u.buff);
  if (code === 'sfd-134-221') assert(p.base.some((x) => x.code === 'token-gold' && x.exhausted));
  if (code === 'sfd-016-221') choose(s, opponent.iid);
  assert(!f.units.includes(opponent));
}
{
  const { s, u, p, f } = equipped('ven-027-166');
  const other = piece();
  p.base.push(other);
  assert.equal(g.moveUnit(s, 'a', other.iid, 0), null);
  assert.equal(u.equipmentMight, 3);
  other.exhausted = false;
  assert.equal(g.moveUnit(s, 'a', other.iid, null), null);
  assert.equal(u.equipmentMight, 1);
}
{
  const { s, u, p, f } = equipped('sfd-086-221');
  f.controllerId = 'a';
  g.beginTurn(s);
  assert.equal(p.base.filter((x) => x.code === 'token-gold' && x.exhausted).length, 2);
}
console.log(
  'PASS: Weaponmaster choices, payments, transfer rollback, Quick-Draw timing, combat, movement, scoring and rescue',
);
{
  const { u, p, s, c, f } = equipped('sfd-090-221');
  assert(g.activateDrive(s, 'a', c.iid));
  f.units.push(piece(undefined, 'b', { buffT: 12 }));
  g.resolveCombat(s, 0, 'a');
  assert.equal(p.banished[0].banishedWith, c.iid);
  assert(!c.attached && p.base.includes(c));
  p.banished.push(piece(undefined, 'a', { banishedWith: 'different' }));
  const runes = p.runesBoard;
  p.runesBoard = [];
  assert(g.activateDrive(s, 'a', c.iid));
  assert(p.base.includes(c));
  p.runesBoard = runes;
  assert.equal(g.activateDrive(s, 'a', c.iid), null);
  assert(!p.base.includes(c));
  assert.equal(p.banished.length, 3);
  resolve(s);
  assert.equal(p.banished.length, 2);
  assert(p.banished.some((x) => x.banishedWith === 'different'));
  assert.equal(p.base.filter((x) => x.code === u.code).length, 1);
  assert(g.activateDrive(s, 'a', c.iid));
  console.log('PASS: The Zero Drive tracks only its own banished units and replays them once');
}
