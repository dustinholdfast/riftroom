// Local repro of the bot's turn: why does botStep play nothing on turn 2?
import { buildGame, endTurn } from '../src/worker/game';
import { BOT_ID, botDeckCards, botStep } from '../src/worker/bot';
const deck = botDeckCards();
console.log('bot deck:', deck.map((d) => d.name));
const g = buildGame([
  { userId: 'HUMAN', name: 'TestDriver', deckCards: [...botDeckCards()] },
  { userId: BOT_ID, name: 'Riftbot', deckCards: deck.map((c) => ({ ...c })) },
], 'HUMAN');
// human setup
const h = g.players.HUMAN;
const legend = botDeckCards()[0];
import { setLegend, takeChampion, readyUp } from '../src/worker/game';
setLegend(g, 'HUMAN', legend.code);
takeChampion(g, 'HUMAN', h.mainDeck.find((u) => u.code !== legend.code)!.code);
readyUp(g, 'HUMAN');
// bot setup via pump
for (let i = 0; i < 10; i++) { const a = botStep(g); if (!a) break; console.log('bot setup:', a); }
console.log('status:', g.status, 'turn:', g.turn, 'active:', g.activePlayer);
// human turn 1: end turn
endTurn(g, 'HUMAN');
// bot turn 2: pump
for (let i = 0; i < 15; i++) {
  const a = botStep(g);
  console.log('bot action:', a);
  if (!a) break;
}
console.log('--- after bot turn ---');
console.log('turn:', g.turn, 'active:', g.activePlayer);
console.log('bot base:', g.players[BOT_ID].base.map((u) => u.name));
console.log('bot hand:', g.players[BOT_ID].hand.map((u) => u.name));
console.log('bot runes:', g.players[BOT_ID].runesBoard.map((r) => `${r.name}(${r.domain})${r.exhausted ? ' X' : ''}`));
for (const e of g.log.slice(-14)) console.log(e.text);
