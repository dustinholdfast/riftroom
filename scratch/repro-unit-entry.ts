// Local engine repro: unit into empty BF must log + take control, not vanish.
import { buildGame, setLegend, takeChampion, readyUp, endTurn, playCard } from '../src/worker/game';
const mk = (code: string, name: string) => ({ code, name });
const g = buildGame([
  { userId: 'P1', name: 'TestDriver', deckCards: [mk('ven-147-166', 'Master of Shadows'), ...Array(6).fill(mk('ven-168-166', "Ol' Poro")), ...Array(4).fill(mk('ven-190-166', 'Block')), ...Array(3).fill(mk('ven-152-166', 'Mournful Witness'))] },
  { userId: 'P2', name: 'PlayerTwo', deckCards: [mk('ven-147-166', 'Master of Shadows'), ...Array(6).fill(mk('ven-168-166', "Ol' Poro")), ...Array(4).fill(mk('ven-190-166', 'Block')), ...Array(3).fill(mk('ven-152-166', 'Mournful Witness'))] },
], 'P1');
const p1 = g.players.P1;
console.log('setup legend:', setLegend(g, 'P1', 'ven-147-166'));
const champ = p1.mainDeck.find((u) => u.code === 'ven-168-166');
if (champ) console.log('champion:', takeChampion(g, 'P1', champ.code));
const p2 = g.players.P2;
console.log('p2 legend:', setLegend(g, 'P2', 'ven-147-166'));
const champ2 = p2.mainDeck.find((u) => u.code === 'ven-168-166');
if (champ2) console.log('p2 champion:', takeChampion(g, 'P2', champ2.code));
console.log('ready1:', readyUp(g, 'P1'));
console.log('ready2:', readyUp(g, 'P2'));
console.log('status:', g.status, 'active:', g.activePlayer, 'turn:', g.turn);
// P1 turn 1: end turn twice to get to turn 3 (P1 acts on odd turns)
endTurn(g, 'P1'); endTurn(g, 'P2'); endTurn(g, 'P1'); endTurn(g, 'P2');
console.log('now turn:', g.turn, 'active:', g.activePlayer, g.phase);
const poro = p1.hand.find((u) => u.name === "Ol' Poro");
console.log('poro in hand:', !!poro, 'runes ready:', p1.runesBoard.filter((r) => !r.exhausted).length);
const err = playCard(g, 'P1', poro!.iid, 0, null, null, null);
console.log('playCard result:', JSON.stringify(err));
console.log('--- LOG ---');
for (const e of g.log.slice(-12)) console.log(e.text);
console.log('BF0:', g.battlefields[0].name, 'controller:', g.battlefields[0].controllerId, 'units:', g.battlefields[0].units.map((u) => u.name));
console.log('hand after:', p1.hand.length, 'showdown:', JSON.stringify(g.showdown));
