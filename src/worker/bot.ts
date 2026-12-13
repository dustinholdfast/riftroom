// Server-side bot opponent ("Riftbot") — plays inside the RoomDO, no socket needed.
// Greedy heuristics: auto-setup, pass Priority/Focus, play affordable units to base,
// move one ready unit to contest an enemy-held battlefield, otherwise end turn.
import cardDb from '../../data/cards.json';
import { GameState, setLegend, takeChampion, readyUp, playCard, moveUnit, endTurn, passPriority, legendAbility, type CardDef } from './game';

export const BOT_ID = 'bot:riftbot';
export const BOT_NAME = 'Riftbot';

const byName = (name: string): CardDef | undefined =>
  (cardDb as unknown as CardDef[]).find((c) => c.name === name);

const BOT_LEGEND = () => byName('Eye of Twilight');
const BOT_UNITS = ['Stalwart Poro', 'Sunlit Guardian', 'Jinx', 'Kraken Hunter'];

/** The bot's deck: Eye of Twilight legend + 13 units, codes resolved from the card DB. */
export function botDeckCards(): { code: string; name: string; imageUrl?: string }[] {
  const out: { code: string; name: string; imageUrl?: string }[] = [];
  const legend = BOT_LEGEND();
  if (legend) out.push({ code: legend.code, name: legend.name, ...(legend.imageUrl ? { imageUrl: legend.imageUrl } : {}) });
  for (const name of BOT_UNITS) {
    const def = byName(name);
    if (!def) continue;
    for (let i = 0; i < 3; i++) out.push({ code: def.code, name: def.name, ...(def.imageUrl ? { imageUrl: def.imageUrl } : {}) });
  }
  return out;
}

const affordable = (s: GameState, energy: number): boolean => {
  const bot = s.players[BOT_ID];
  return bot.runesBoard.filter((r) => !r.exhausted).length >= energy;
};

/**
 * Performs exactly ONE bot action (or nothing). The DO pumps this in a loop after
 * every state change, so the bot reacts to the human's moves within the same turn.
 * Returns a short label of what it did, or null when it has no action.
 */
export function botStep(s: GameState): string | null {
  const bot = s.players[BOT_ID];
  if (!bot) return null;

  if (s.status === 'setup') {
    if (!bot.legendCode) {
      const legend = BOT_LEGEND();
      if (legend) { setLegend(s, BOT_ID, legend.code); return 'pledged legend'; }
    }
    if (!bot.championZone.length) {
      const champ = bot.mainDeck.find((u) => (cardDb as unknown as CardDef[]).some((c) => c.code === u.code && c.type === 'Unit'));
      if (champ) { takeChampion(s, BOT_ID, champ.code); return 'set champion'; }
    }
    if (!bot.ready) { readyUp(s, BOT_ID); return 'readied up'; }
    return null;
  }

  if (s.status !== 'playing') return null;

  // Priority windows: answer or pass.
  if (s.chain.length > 0 && s.awaiting.includes(BOT_ID)) {
    passPriority(s, BOT_ID);
    return 'passed priority';
  }
  if (s.showdown && s.showdown.focusId === BOT_ID) {
    passPriority(s, BOT_ID);
    return 'passed focus';
  }
  if (s.activePlayer !== BOT_ID || s.phase !== 'main') return null;

  // 1) Use the Legend's ability when it is cheap and the hand can spare a card.
  const legendDef = bot.legendCode ? (cardDb as unknown as CardDef[]).find((c) => c.code === bot.legendCode) : undefined;
  if (legendDef?.act && !bot.legendExhausted && bot.hand.length >= 2 && affordable(s, legendDef.act.energy || 0)) {
    const err = legendAbility(s, BOT_ID, null, bot.hand[bot.hand.length - 1].iid);
    if (!err) return 'used legend ability';
  }

  // 2) Play the most expensive affordable unit to the base.
  const units = bot.hand
    .filter((u) => (cardDb as unknown as CardDef[]).find((c) => c.code === u.code)?.type === 'Unit')
    .sort((a, b) => ((cardDb as unknown as CardDef[]).find((c) => c.code === b.code)?.energy ?? 0) - ((cardDb as unknown as CardDef[]).find((c) => c.code === a.code)?.energy ?? 0));
  for (const u of units) {
    const err = playCard(s, BOT_ID, u.iid, null, null, null, null);
    if (!err) return `played ${u.name}`;
  }

  // 3) Move a ready unit to contest: prefer an uncontrolled/empty battlefield, then any enemy-held one.
  const readyBase = bot.base.filter((u) => !u.exhausted && !u.cantMove);
  if (readyBase.length) {
    const targets = s.battlefields
      .map((bf, idx) => ({ idx, bf }))
      .filter(({ bf }) => bf.controllerId !== BOT_ID)
      .sort((a, b) => (a.bf.units.length - b.bf.units.length)); // emptiest first
    for (const u of readyBase) {
      for (const { idx } of targets) {
        const err = moveUnit(s, BOT_ID, u.iid, idx);
        if (!err) return `moved ${u.name}`;
      }
    }
  }

  // 4) Nothing left to do.
  const endErr = endTurn(s, BOT_ID);
  if (!endErr) return 'ended turn';
  return null;
}
