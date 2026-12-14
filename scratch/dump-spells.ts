// Dump ability text for all spells lacking fx
import cardDb from '../data/cards.json';
const db = cardDb as { code: string; name: string; type: string; fx?: unknown[]; ability?: string; kw?: Record<string, unknown> }[];
const out = db.filter((c) => c.type === 'Spell' && !(c.fx || []).length);
console.log('count:', out.length);
for (const s of out) {
  console.log(`## ${s.name} [${s.code}] kw=${JSON.stringify(s.kw || {})}\n   ${(s.ability || '(no ability)').replace(/\n/g, ' ~ ')}`);
}
