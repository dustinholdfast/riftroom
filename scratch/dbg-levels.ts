import { buildGame, endTurn, setLegend, takeChampion, readyUp } from '../src/worker/game';
import { BOT_ID, botDeckCards, botStep } from '../src/worker/bot';
const g = buildGame([
  { userId: 'HUMAN', name: 'TestDriver', deckCards: botDeckCards('normal').map((c) => ({ ...c })) },
  { userId: BOT_ID, name: 'Riftbot', deckCards: botDeckCards('normal').map((c) => ({ ...c })) },
], 'HUMAN');
const h = g.players.HUMAN;
setLegend(g, 'HUMAN', botDeckCards()[0].code);
takeChampion(g, 'HUMAN', h.mainDeck[0].code);
readyUp(g, 'HUMAN');
for (let i = 0; i < 5; i++) { const a = botStep(g, 'normal'); if (!a) break; console.log('setup:', a); }
console.log('status:', g.status, 'active:', g.activePlayer, 'turn:', g.turn);
console.log('endTurn:', endTurn(g, 'HUMAN'));
console.log('now:', g.status, 'active:', g.activePlayer, 'turn:', g.turn, 'phase:', g.phase);
for (let i = 0; i < 15; i++) {
  const a = botStep(g, 'normal');
  console.log('bot:', a);
  if (!a) break;
}
