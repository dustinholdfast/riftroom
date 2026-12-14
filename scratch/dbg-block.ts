import { buildGame, endTurn, setLegend, takeChampion, readyUp, playCard, passPriority } from '../src/worker/game';
import { BOT_ID, botDeckCards, botStep } from '../src/worker/bot';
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
// fast-forward turns (both sides) until it's the human's turn AND the bot holds a BF
for (let i = 0; i < 20; i++) {
  const bfIdx = g.battlefields.findIndex((b) => b.controllerId === BOT_ID);
  const hasUnit = g.players.HUMAN.hand.some((u) => (botDeckCards('normal').find((d) => d.code === u.code) || {}).name);
  if (g.activePlayer === 'HUMAN' && bfIdx >= 0 && hasUnit && g.turn >= 4) break;
  for (let j = 0; j < 15; j++) { if (!botStep(g, 'hard')) break; }
  endTurn(g, g.activePlayer);
}
console.log('turn:', g.turn, 'active:', g.activePlayer);
const bfIdx = g.battlefields.findIndex((b) => b.controllerId === BOT_ID);
const poro = g.players.HUMAN.hand.find((u) => u.name === "Ol' Poro");
console.log('bot-held BF:', bfIdx, 'poro in hand:', !!poro);
if (bfIdx >= 0 && poro && g.activePlayer === 'HUMAN') {
  const err = playCard(g, 'HUMAN', poro.iid, bfIdx, null, null, null);
  console.log('attack:', err ?? 'ok', 'showdown:', JSON.stringify(g.showdown));
  if (g.showdown) {
    if (g.showdown.focusId === 'HUMAN') console.log('human passes focus:', passPriority(g, 'HUMAN') ?? 'ok');
    // Force a Block into the bot's hand + ready runes so the reaction is testable
    const blockDef = botDeckCards('hard').map((c) => c.name === 'Block' ? c : null).find(Boolean);
    if (blockDef) g.players[BOT_ID].hand.push({ iid: 'test-block', code: blockDef.code, name: 'Block', ownerId: BOT_ID, damage: 0, exhausted: false, stunned: false, buffT: 0, shieldT: 0, tankT: false, assaultT: 0, cantMove: false });
    for (let i = 0; i < 15; i++) { const a = botStep(g, 'hard'); if (!a) break; console.log('bot:', a); }
  }
}
for (const e of g.log.slice(-12)) console.log(e.text);
