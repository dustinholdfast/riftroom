import { build } from 'esbuild';
import assert from 'node:assert/strict';
const bundle = await build({
  entryPoints: ['web/src/Practice.tsx'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  define: { 'import.meta.env.MODE': JSON.stringify('test') },
  write: false,
  loader: { '.css': 'empty' },
});
const mod = { exports: {} };
new Function('module', 'exports', bundle.outputFiles[0].text)(mod, mod.exports);
for (const deck of ['normal', 'hard'])
  for (const level of ['easy', 'normal', 'hard']) {
    const g = mod.exports.start(deck, level);
    assert.equal(g.status, 'playing');
    assert.equal(g.players.practice.championZone[0].name, 'Shen');
    assert.equal(Object.keys(g.players).length, 2);
    assert(g.players.practice.hand.length >= 4);
  }
console.log('PASS: two practice starters against all three difficulties');
