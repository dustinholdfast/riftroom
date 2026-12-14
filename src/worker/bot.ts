// Server-side bot opponent — plays inside the RoomDO, no socket needed.
// Three difficulty levels: easy (Novice) plays passively, normal (Riftbot) is greedy,
// hard (Elite) picks winnable fights, reinforces, and answers with [Reaction] cards.
import cardDb from '../../data/cards.json';
import { GameState, setLegend, takeChampion, readyUp, playCard, moveUnit, endTurn, passPriority, legendAbility, type CardDef } from './game';

export const BOT_ID = 'bot:riftbot';
export type BotLevel = 'easy' | 'normal' | 'hard';
export const BOT_NAME: Record<BotLevel, string> = { easy: 'Riftbot Novice', normal: 'Riftbot', hard: 'Riftbot Elite' };

const db = () => cardDb as unknown as CardDef[];
const byName = (name: string): CardDef | undefined => db().find((c) => c.name === name);

const BOT_LEGEND = () => byName('Eye of Twilight');

/** Decks per level: codes resolved from the card DB at call time. */
export function botDeckCards(level: BotLevel = 'normal'): { code: string; name: string; imageUrl?: string }[] {
  const out: { code: string; name: string; imageUrl?: string }[] = [];
  const legend = BOT_LEGEND();
  if (legend) out.push({ code: legend.code, name: legend.name, ...(legend.imageUrl ? { imageUrl: legend.imageUrl } : {}) });
  const mix: Record<BotLevel, [string, number][]> = {
    easy: [['Stalwart Poro', 6], ['Mournful Witness', 3], ['Sunlit Guardian', 3]],
    normal: [['Stalwart Poro', 3], ['Sunlit Guardian', 3], ['Jinx', 3], ['Kraken Hunter', 3]],
    hard: [['Stalwart Poro', 2], ['Sunlit Guardian', 3], ['Jinx', 3], ['Kraken Hunter', 3], ['Block', 2]],
  };
  for (const [name, count] of mix[level]) {
    const def = byName(name);
    if (!def) continue;
    for (let i = 0; i < count; i++) out.push({ code: def.code, name: def.name, ...(def.imageUrl ? { imageUrl: def.imageUrl } : {}) });
  }
  return out;
}

const readyRunes = (s: GameState): number => s.players[BOT_ID].runesBoard.filter((r) => !r.exhausted).length;
const unitDef = (code: string): CardDef | undefined => db().find((c) => c.code === code);

/** Total Might of the enemy units standing at a battlefield (0 if none). */
function enemyMightAt(s: GameState, idx: number): number {
  return s.battlefields[idx].units
    .filter((u) => u.ownerId !== BOT_ID)
    .reduce((sum, u) => sum + (unitDef(u.code)?.might ?? 0) + (u.buffT || 0), 0);
}

/**
 * Performs exactly ONE bot action (or nothing). The DO pumps this in a loop after
 * every state change, so the bot reacts to the human's moves within the same turn.
 * Returns a short label of what it did, or null when it has no action.
 */
export function botStep(s: GameState, level: BotLevel = 'normal'): string | null {
  const bot = s.players[BOT_ID];
  if (!bot) return null;
  // Per-turn budget for the bot (Easy is limited; others effectively unlimited).
  if (!s.botTurn || s.botTurn.turn !== s.turn) s.botTurn = { turn: s.turn, plays: 0, moves: 0 };
  const budget = s.botTurn;

  if (s.status === 'setup') {
    if (!bot.legendCode) {
      const legend = BOT_LEGEND();
      if (legend) { setLegend(s, BOT_ID, legend.code); return 'pledged legend'; }
    }
    if (!bot.championZone.length) {
      const champ = bot.mainDeck.find((u) => unitDef(u.code)?.type === 'Unit');
      if (champ) { takeChampion(s, BOT_ID, champ.code); return 'set champion'; }
    }
    if (!bot.ready) { readyUp(s, BOT_ID); return 'readied up'; }
    return null;
  }

  if (s.status !== 'playing') return null;

  // --- Priority windows ---
  if (s.chain.length > 0 && s.awaiting.includes(BOT_ID)) {
    // Elite answers with a useful Reaction instead of passing; the others always pass.
    if (level === 'hard') {
      const bfIdx = s.showdown?.bfIdx;
      const myUnit = bfIdx !== undefined ? s.battlefields[bfIdx]?.units.find((u) => u.ownerId === BOT_ID) : undefined;
      const reaction = bot.hand.find((u) => {
        const d = unitDef(u.code);
        return d?.kw?.reaction && !d.needUnit === false && u.iid; // Reactions that need a unit target
      });
      if (myUnit && reaction) {
        const err = playCard(s, BOT_ID, reaction.iid, null, myUnit.iid, null, null);
        if (!err) return `reacted with ${reaction.name}`;
      }
    }
    passPriority(s, BOT_ID);
    return 'passed priority';
  }
  if (s.showdown && s.showdown.focusId === BOT_ID) {
    // Elite shields its own unit at the pending battlefield before giving up Focus.
    if (level === 'hard') {
      const myUnit = s.battlefields[s.showdown.bfIdx]?.units.find((u) => u.ownerId === BOT_ID);
      const block = bot.hand.find((u) => unitDef(u.code)?.name === 'Block');
      if (myUnit && block && readyRunes(s) >= (unitDef(block.code)?.energy ?? 0)) {
        const err = playCard(s, BOT_ID, block.iid, null, myUnit.iid, null, null);
        if (!err) return 'reacted with Block';
      }
    }
    passPriority(s, BOT_ID);
    return 'passed focus';
  }
  if (s.activePlayer !== BOT_ID || s.phase !== 'main') return null;

  // --- Main phase ---
  // Legend ability: Elite/Normal use it when affordable and the hand can spare a card.
  const legendDef = bot.legendCode ? unitDef(bot.legendCode) : undefined;
  if (level !== 'easy' && legendDef?.act && !bot.legendExhausted && bot.hand.length >= 2 && readyRunes(s) >= (legendDef.act.energy || 0)) {
    const err = legendAbility(s, BOT_ID, null, bot.hand[bot.hand.length - 1].iid);
    if (!err) return 'used legend ability';
  }

  // Play a unit to the base. Easy plays the cheapest; Normal/Elite the most expensive.
  // Elite keeps 2 Energy ready if it holds a Reaction card — it wants to answer on your turn.
  const hasReaction = bot.hand.some((u) => unitDef(u.code)?.kw?.reaction);
  const units = bot.hand.filter((u) => unitDef(u.code)?.type === 'Unit');
  const byCostAsc = [...units].sort((a, b) => (unitDef(a.code)?.energy ?? 0) - (unitDef(b.code)?.energy ?? 0));
  const byCostDesc = [...byCostAsc].reverse();
  const order = level === 'easy' ? byCostAsc : byCostDesc;
  for (const u of order) {
    if (level === 'easy' && budget.plays >= 1) break;
    const cost = unitDef(u.code)?.energy ?? 0;
    if (level === 'hard' && hasReaction && readyRunes(s) - cost < 2) break;
    const err = playCard(s, BOT_ID, u.iid, null, null, null, null);
    if (!err) { budget.plays++; return `played ${u.name}`; }
  }

  // Move a ready unit. Easy: only to empty, uncontrolled battlefields (never fights).
  // Normal: emptiest non-controlled battlefield. Elite: scores fights and reinforces.
  const readyBase = bot.base.filter((u) => !u.exhausted && !u.cantMove);
  if (readyBase.length) {
    let best: { unit: typeof readyBase[0]; idx: number; score: number } | null = null;
    for (const u of readyBase) {
      const myMight = (unitDef(u.code)?.might ?? 0) + (u.buffT || 0);
      for (let idx = 0; idx < s.battlefields.length; idx++) {
        const bf = s.battlefields[idx];
        if (level === 'easy' && (bf.units.length > 0 || bf.controllerId)) continue;
        if (bf.controllerId === BOT_ID && bf.units.every((x) => x.ownerId === BOT_ID)) continue; // already fully mine
        const eMight = enemyMightAt(s, idx);
        let score: number;
        if (level === 'easy') score = 1;
        else if (eMight === 0) score = bf.controllerId === BOT_ID ? 2 : 3; // free takeover
        else if (level === 'hard') score = myMight > eMight ? 4 : 0;      // only pick fights it wins
        else score = myMight >= eMight ? 1 : 0;                            // Normal fights fair odds
        if (!best || score > best.score) best = { unit: u, idx, score };
      }
    }
    if (best && best.score > 0) {
      if (level === 'easy' && budget.moves >= 1) return null;
      const err = moveUnit(s, BOT_ID, best.unit.iid, best.idx);
      if (!err) { budget.moves++; return `moved ${best.unit.name}`; }
    }
  }

  const endErr = endTurn(s, BOT_ID);
  if (!endErr) return 'ended turn';
  return null;
}
