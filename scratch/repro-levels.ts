// Compare the three bot levels over 9 bot turns each.
import { buildGame, endTurn, setLegend, takeChampion, readyUp, type GameState } from '../src/worker/game';
import { BOT_ID, BOT_NAME, botDeckCards, botStep, type BotLevel } from '../src/worker/bot';

function simulate(level: BotLevel): string[] {
  const g: GameState = buildGame([
    { userId: 'HUMAN', name: 'TestDriver', deckCards: botDeckCards('normal').map((c) => ({ ...c })) },
    { userId: BOT_ID, name: BOT_NAME[level], deckCards: botDeckCards(level).map((c) => ({ ...c })) },
  ], 'HUMAN');
  // human setup (fast-forward)
  const h = g.players.HUMAN;
  const humanLegend = botDeckCards('normal')[0];
  setLegend(g, 'HUMAN', humanLegend.code);
  takeChampion(g, 'HUMAN', h.mainDeck.find((u) => u.code !== humanLegend.code)!.code);
  readyUp(g, 'HUMAN');
  const acts: string[] = [];
  const pump = () => { for (let i = 0; i < 15; i++) { const a = botStep(g, level); if (!a) break; acts.push(`t${g.turn}:${a}`); } };
  pump(); // bot setup
  for (let turn = 0; turn < 10; turn++) {
    const err = endTurn(g, 'HUMAN');
    if (err || g.status === 'gameover') break;
    pump();
  }
  return acts;
}

for (const level of ['easy', 'normal', 'hard'] as BotLevel[]) {
  console.log(`\n===== ${BOT_NAME[level]} (${level}) =====`);
  console.log(simulate(level).join('\n'));
}
console.log('\nDone');
