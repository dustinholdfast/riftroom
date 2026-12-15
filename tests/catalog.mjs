import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const result = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
 export * from './src/audit';export * from './src/support';export * from './src/worker/game';export * from './src/review';
`,
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const g = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64')
);
const db = JSON.parse(readFileSync('data/cards.json'));
assert.deepEqual(db, JSON.parse(readFileSync('web/public/cards.json')));
const rows = g.audit(db);
assert.equal(rows.length, 1407);
assert.equal(new Set(rows.map((r) => r.code)).size, rows.length);
for (const row of rows) {
  const c = g.cardDef(row.code);
  assert(c && row.status === g.support(c), row.code);
  assert(row.name && row.note && row.evidence);
  if (row.type === 'Spell') assert(c.fx?.length);
  if (row.work === 'Fixed') assert(g.reviewed[row.code]);
}
const totals = g.totals(rows);
assert.deepEqual(
  totals.map((t) => t.before),
  [118, 401, 886, 2],
);
assert(totals[0].count >= 160);
assert.equal(rows.filter((r) => r.work === 'Fixed').length, 20);
assert.equal(rows.filter((r) => r.work === 'Verified').length, 29);
assert.equal(rows.filter((r) => r.flags.includes('Missing Power domain')).length, 7);
console.table(totals);
for (const topic of new Set(rows.flatMap((r) => r.topics))) {
  const remaining = rows.filter((r) => r.topics.includes(topic) && ['Manual', 'Partial'].includes(r.status));
  console.log(topic, remaining.length, new Set(remaining.map((r) => r.name)).size, 'names');
}
if (process.argv[2]) writeFileSync(process.argv[2], g.csv(rows));
console.log('PASS: catalog, labels, evidence and Worker definitions agree');
