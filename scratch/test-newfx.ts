// Spot-test the new fx kinds end-to-end through the engine.
import { buildGame, readyUp, setLegend, takeChampion, playCard, passPriority, endTurn, cardDef } from '../src/worker/game';
import { BOT_ID, botDeckCards, botStep } from '../src/worker/bot';
import cardDb from '../data/cards.json';
const byName = (name: string) => (cardDb as { code: string; name: string }[]).find((c) => c.name === name)!;
const g = buildGame([
  { userId: 'HUMAN', name: 'TestDriver', deckCards: botDeckCards('normal').map((c) => ({ ...c })) },
  { userId: BOT_ID, name: 'Riftbot', deckCards: botDeckCards('normal').map((c) => ({ ...c })) },
], 'HUMAN');
const h = g.players.HUMAN;
setLegend(g, 'HUMAN', botDeckCards()[0].code);
takeChampion(g, 'HUMAN', h.mainDeck[0].code);
readyUp(g, 'HUMAN');
for (let i = 0; i < 10; i++) { if (!botStep(g)) break; }
// make it the human's turn
while (g.activePlayer !== 'HUMAN' && g.status === 'playing') { for (let i = 0; i < 15; i++) { if (!botStep(g)) break; } endTurn(g, BOT_ID); }
console.log('turn', g.turn, 'active', g.activePlayer);

const cast = (name: string, targetIid?: string, bfIdx: number | null = null) => {
  g.players.HUMAN.runesBoard.forEach((r) => { r.exhausted = false; }); // top up for the test
  // put the spell in hand, cast it, then pass priority ×2 so it resolves
  const def = cardDef(byName(name).code);
  if (!def) { console.log(`?? ${name} not found`); return; }
  h.hand.push({ iid: `t-${name}`, code: def.code, name: def.name, ownerId: 'HUMAN', damage: 0, exhausted: false, stunned: false, buffT: 0, shieldT: 0, tankT: false, assaultT: 0, cantMove: false });
  const err = playCard(g, 'HUMAN', `t-${name}`, bfIdx, targetIid, null, null);
  console.log(`cast ${name}:`, err ?? 'ok');
  if (err) { h.hand = h.hand.filter((u) => u.iid !== `t-${name}`); return; }
  passPriority(g, 'HUMAN');
  passPriority(g, BOT_ID);
  // resolve remaining chain items if any
  for (let i = 0; i < 5; i++) { if (!g.chain.length) break; passPriority(g, 'HUMAN'); passPriority(g, BOT_ID); }
};
let unit = h.base[0];
if (!unit) {
  // stage a simple unit at the base for spell tests
  unit = { iid: 'test-unit', code: botDeckCards()[1].code, name: 'Test Poro', ownerId: 'HUMAN', damage: 0, exhausted: false, stunned: false, buffT: 0, shieldT: 0, tankT: false, assaultT: 0, cantMove: false };
  h.base.push(unit);
}
console.log('test unit:', unit.name, 'might:', cardDef(unit.code)?.might);

cast('Dragon Form', unit.iid);            // mightSet 5
console.log('after Dragon Form -> base might (set):', unit.mightSetT);
cast('Rally for War');                     // 3 tokens to base
console.log('base size after tokens:', h.base.length);
g.players.HUMAN.runesBoard.push({ iid: 't-order', code: 'rune-order', name: 'Order Rune', domain: 'Order', exhausted: false });
cast('Ki Barrier', unit.iid);              // prevent 7 (needs Order)
console.log('preventT:', unit.preventT);
const weak = h.base[h.base.length - 1];    // a 1-might token
for (let i = 0; i < 3; i++) g.players.HUMAN.runesBoard.push({ iid: `t-e${i}`, code: 'rune-e', name: 'Energy Rune', domain: 'Calm', exhausted: false });
g.players.HUMAN.runesBoard.push({ iid: 't-ch', code: 'rune-ch', name: 'Chaos Rune', domain: 'Chaos', exhausted: false });
cast('Wind and Ghosts', weak.iid);         // banish if <=3 might, else bounce
console.log('weak token still on base?', h.base.some((u) => u.iid === weak.iid), '| in trash?', g.players.HUMAN.trash.some((u) => u.iid === weak.iid));
const big = { iid: 'test-big', code: botDeckCards()[12].code, name: 'Test Big', ownerId: 'HUMAN', damage: 0, exhausted: false, stunned: false, buffT: 0, shieldT: 0, tankT: false, assaultT: 0, cantMove: false };
h.base.push(big);
for (let i = 0; i < 3; i++) g.players.HUMAN.runesBoard.push({ iid: `t-f${i}`, code: 'rune-e', name: 'Energy Rune', domain: 'Calm', exhausted: false });
g.players.HUMAN.runesBoard.push({ iid: 't-ch2', code: 'rune-ch', name: 'Chaos Rune', domain: 'Chaos', exhausted: false });
cast('Wind and Ghosts', big.iid);          // big unit -> bounced to hand
console.log('big bounced to hand?', h.hand.some((u) => u.iid === big.iid));
