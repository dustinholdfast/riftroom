import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
 export * from './src/worker/game'; export * from './src/worker/bot'; export * from './src/support';
 export * from './src/effectChecks';export * from './src/review';export * from './src/combat'; export * from './src/worker/room';`,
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
export { g, table, piece, basic };
