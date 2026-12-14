import { buildGame, endTurn, setLegend, takeChampion, readyUp, playCard, moveUnit, passPriority } from '../src/worker/game';
import { BOT_ID, botDeckCards, botStep } from '../src/worker/bot';
import cardDb from '../data/cards.json';
const isUnit = (code: string) => (cardDb as { code: string; type: string }[]).some((c) => c.code === code && c.type === 'Unit');
const g = buildGame([
  { userId: 'HUMAN', name: 'TestDriver', deckCards: botDeckCards('normal').map((c) => ({ ...c })) },
  { userId: BOT_ID, name: 'Riftbot Elite', deckCards: botDeckCards('hard').map((c) => ({ ...c })) },
], 'HUMAN');
const h = g.players.HUMAN;
const hl = botDeckCards('normal')[0];
setLegend(g, 'HUMAN', hl.code);
takeChampion(g, 'HUMAN', h.mainDeck[1].code);
readyUp(g, 'HUMAN');
for (let i = 0; i < 10; i++) { if (!botStep(g, 'hard')) break; }
// Ensure it's the human's turn (skip bot turn 1 if it goes first)
while (g.activePlayer !== 'HUMAN' && g.status === 'playing') {
  for (let j = 0; j < 15; j++) { if (!botStep(g, 'hard')) break; }
  endTurn(g, BOT_ID);
}
console.log('human turn:', g.turn);
// Fast-forward full turns (bot pumps + both end turns) until the bot holds a BF with a unit and it's the human's turn
for (let i = 0; i < 12; i++) {
  if (g.activePlayer === 'HUMAN') {
    const bfHeld = g.battlefields.some((b) => b.controllerId === BOT_ID && b.units.some((u) => u.ownerId === BOT_ID));
    if (bfHeld) break;
    endTurn(g, 'HUMAN');
  }
  for (let j = 0; j < 15; j++) { if (!botStep(g, 'hard')) break; }
  if (g.activePlayer === BOT_ID) endTurn(g, BOT_ID);
}
console.log('staged: turn', g.turn, 'active', g.activePlayer, 'botHeld:', g.battlefields.map((b, i) => `${i}:${b.controllerId === BOT_ID ? 'bot' : b.controllerId}`).join(','));
// Human attacks the bot-held BF
const bfIdx = g.battlefields.findIndex((b) => b.controllerId === BOT_ID && b.units.some((u) => u.ownerId === BOT_ID));
const atk = h.hand.find((u) => isUnit(u.code) && ((cardDb as { code: string; type: string; energy: number }[]).find((c) => c.code === u.code)?.energy ?? 9) <= h.runesBoard.filter((r) => !r.exhausted).length);
console.log('human plays', atk?.name, '-> BF' + bfIdx, ':', playCard(g, 'HUMAN', atk!.iid, bfIdx, null, null, null) ?? 'ok');
console.log('showdown:', JSON.stringify(g.showdown));
if (g.showdown?.focusId === 'HUMAN') passPriority(g, 'HUMAN');
// Bot has focus: inject Block + ensure 2 ready runes
const blockDef = botDeckCards('hard').find((c) => c.name === 'Block')!;
g.players[BOT_ID].hand.push({ iid: 'test-block', code: blockDef.code, name: 'Block', ownerId: BOT_ID, damage: 0, exhausted: false, stunned: false, buffT: 0, shieldT: 0, tankT: false, assaultT: 0, cantMove: false });
g.players[BOT_ID].runesBoard.slice(0, 2).forEach((r) => { r.exhausted = false; });
const myUnit = g.battlefields[0].units.find((u) => u.ownerId === BOT_ID);
console.log('bot unit at BF0:', myUnit?.name, '| ready runes:', g.players[BOT_ID].runesBoard.filter((r) => !r.exhausted).length);
for (let i = 0; i < 15; i++) { const a = botStep(g, 'hard'); if (!a) break; console.log('bot:', a); }
for (const e of g.log.slice(-8)) console.log('LOG:', e.text);
