// Riftbound rules engine (Core Rules rev 2026-10-09) for Riftroom.
// Implemented: 6-phase turn structure (Awaken, Beginning+hold scoring, Channel,
// Draw, Main, Ending+heal+pool clear), rune payment (exhaust=Energy, recycle=
// Power of the rune's domain, recycled rune goes to the bottom of the rune deck),
// unit play with auto-pay, unit movement, non-combat showdowns (empty battlefield
// takeover = conquer), combat (Might totals, Assault/Tank/Shield keywords,
// simultaneous damage, lethal-first assignment, Tank order), combat cleanup +
// global heal, Hunt XP on conquer/hold, Victory Score 8.
// Out of scope (next milestone): spell/gear effects, Legend abilities, Champion
// Zone, Hidden cards, Stun application (keyword parsed but nothing applies it).
import cardDb from '../../data/cards.json';
import { applyEffects } from '../spells';
import { banned, eligible } from '../validation';

export interface CardDef {
  code: string; name: string; subtitle?: string; fullName?: string; set?: string;
  type: string; energy: number | null; power: number | null; might: number | null;
  domains: string[]; kw: { hunt?: number; assault?: number; tank?: boolean; shield?: number; deploy?: boolean; action?: boolean; reaction?: boolean };
  fx?: { k: string; n?: number; bf?: boolean; dom?: string | null; scope?: string; minPower?: number; condSpell?: boolean; gear?: boolean; cantMove?: boolean; maxMight?: number; might?: number; nFromMight?: boolean }[];
  needUnit?: boolean; unitScope?: string; needBf?: boolean; addCost?: boolean;
  act?: { energy: number; exhaust: boolean; fx: ChainItem['fx']; needUnit?: boolean; unitScope?: string };
  ability?: string;
  imageUrl?: string;
}
const DB = new Map<string, CardDef>(applyEffects(cardDb as unknown as CardDef[]).map((c) => [c.code, c]));
export const cardDef = (code: string): CardDef | undefined => DB.get(code);

export const VICTORY_SCORE = 8; // rule: Victory Score is 8 in a Duel
export const RUNE_DECK_SIZE = 12;
export const OPENING_HAND = 4;
const BASIC_RUNES = ['Body', 'Calm', 'Chaos', 'Fury', 'Mind', 'Order'];
const PHASES = ['awaken', 'beginning', 'channel', 'draw', 'main', 'ending'] as const;
export type Phase = (typeof PHASES)[number];

export interface GameUnit {
  iid: string; code: string; name: string; imageUrl?: string;
  ownerId: string; damage: number; exhausted: boolean; stunned: boolean;
  buffT: number; shieldT: number; // temporary until end of turn (spells)
  mightSetT?: number; preventT?: number;
  tankT: boolean; assaultT: number; cantMove: boolean;
}
export interface ChainItem {
  id: string; code: string; name: string; ownerId: string;
  fx: { k: string; n?: number; bf?: boolean; dom?: string | null; scope?: string; minPower?: number; condSpell?: boolean; gear?: boolean; cantMove?: boolean }[];
  targetIid?: string; addCostIid?: string; bfIdx?: number | null; discardIid?: string;
}
export interface Showdown { bfIdx: number; starterId: string; focusId: string; passed: number }
export interface RuneOnBoard { iid: string; code: string; name: string; domain: string; exhausted: boolean }
export interface GamePlayer {
  userId: string; name: string; legendCode: string | null; legendName: string | null;
  legendExhausted: boolean;
  base: GameUnit[];
  mainDeck: GameUnit[]; hand: GameUnit[]; trash: GameUnit[];
  championZone: GameUnit[];
  runeDeck: { code: string; name: string; domain: string }[];
  runesBoard: RuneOnBoard[];
  score: number; xp: number;
  ready: boolean; mulliganTaken: boolean; firstTurnDone: boolean;
  fanfare?: number[];
}
export interface Battlefield { code: string; name: string; imageUrl?: string; controllerId: string | null; units: GameUnit[] }
export interface GameState {
  status: 'setup' | 'playing' | 'gameover';
  phase: Phase; turn: number; activePlayer: string; firstPlayerId: string;
  winnerId: string | null;
  battlefields: Battlefield[];
  players: Record<string, GamePlayer>;
  log: { t: number; text: string }[];
  chain: ChainItem[];
  showdown: Showdown | null;
  awaiting: string[]; // players who may act on the chain before the newest item resolves
  spellsPlayed: Record<string, number>;
  /** Transient per-turn bot budget (plays/moves this turn) — reset whenever the turn number changes. */
  botTurn?: { turn: number; plays: number; moves: number };
}
export type ZoneName = 'hand' | 'deck' | 'trash' | 'battlefield';

const mkUnit = (c: CardDef, ownerId: string): GameUnit => ({
  iid: crypto.randomUUID(), code: c.code, name: c.name,
  ...(c.imageUrl ? { imageUrl: c.imageUrl } : {}),
  ownerId, damage: 0, exhausted: false, stunned: false, buffT: 0, shieldT: 0,
  tankT: false, assaultT: 0, cantMove: false,
});
const log = (s: GameState, text: string) => {
  s.log.push({ t: Date.now(), text });
  if (s.log.length > 150) s.log.splice(0, s.log.length - 150);
};
const shuffle = <T,>(a: T[]): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const unitsAt = (s: GameState, bfIdx: number): GameUnit[] => s.battlefields[bfIdx]?.units ?? [];
const playerUnitsAt = (s: GameState, bfIdx: number, userId: string): GameUnit[] =>
  unitsAt(s, bfIdx).filter((u) => u.ownerId === userId);

/** Effective Might: base + Shield keyword/temp while defending at a battlefield + temp buffs. */
export function effectiveMight(u: GameUnit, defending: boolean): number {
  const def = cardDef(u.code);
  let m = u.mightSetT !== undefined ? u.mightSetT : (def?.might ?? 0);
  if (defending) m += (def?.kw.shield ?? 0) + (u.shieldT || 0);
  m += u.buffT || 0;
  return Math.max(0, m);
}
/** Central damage entry point: Prevention pools absorb damage before it sticks. */
function applyDamage(s: GameState, u: GameUnit, n: number): void {
  let dmg = n;
  const prev = u.preventT || 0;
  if (prev > 0 && dmg > 0) {
    const used = Math.min(prev, dmg);
    u.preventT = prev - used;
    dmg -= used;
    if (used > 0) log(s, `${u.name} prevents ${used} damage.`);
  }
  if (dmg > 0) u.damage += dmg;
}
function assaultBonus(u: GameUnit): number {
  const def = cardDef(u.code);
  return (def?.kw.assault ?? 0) + (u.assaultT || 0); // +N Might while attacker
}

export function buildGame(players: { userId: string; name: string; deckCards: { code: string; name: string; imageUrl?: string }[] }[], rngFirst?: string): GameState {
  const s: GameState = {
    status: 'setup', phase: 'awaken', turn: 0, activePlayer: '', firstPlayerId: rngFirst || '',
    winnerId: null, battlefields: [], players: {}, log: [],
    chain: [], showdown: null, awaiting: [], spellsPlayed: {},
  };
  const battlefieldPool = shuffle((cardDb as unknown as CardDef[]).filter((c) => c.type === 'Battlefield' && !banned(c)));
  players.forEach((p, idx) => {
    const supplied = p.deckCards.map(u=>cardDef(u.code)).filter((c):c is CardDef=>!!c);
    const legends = supplied.filter(c=>c.type==='Legend');
    const legend = legends.length===1 ? legends[0] : undefined;
    const deck = p.deckCards.filter(u=>!['Rune','Legend','Battlefield','Token'].includes(cardDef(u.code)?.type || '')).map((u) => ({
      iid: crypto.randomUUID(), code: u.code, name: u.name,
      ...(u.imageUrl ? { imageUrl: u.imageUrl } : {}),
      ownerId: p.userId, damage: 0, exhausted: false, stunned: false, buffT: 0, shieldT: 0,
      tankT: false, assaultT: 0, cantMove: false,
    }));
    // Keep supplied runes, filling empty slots for older main-only lists.
    const domains = [...new Set(deck.map((u) => cardDef(u.code)?.domains?.[0]).filter((d): d is string => !!d && BASIC_RUNES.includes(d)))];
    const domainList = domains.length ? domains : ['Fury'];
    const runeDeck = supplied.filter(c=>c.type==='Rune').slice(0,RUNE_DECK_SIZE)
      .map(c=>({code:c.code,name:c.name,domain:c.domains[0]}));
    for (let i = runeDeck.length; i < RUNE_DECK_SIZE; i++) {
      const dom = domainList[i % domainList.length];
      const runeCard = (cardDb as unknown as CardDef[]).find((c) => c.type === 'Rune' && c.domains[0] === dom);
      if (runeCard) runeDeck.push({ code: runeCard.code, name: runeCard.name, domain: dom });
    }
    s.players[p.userId] = {
      userId: p.userId, name: p.name, legendCode: legend?.code ?? null, legendName: legend?.name ?? null, legendExhausted: false,
      base: [],
      mainDeck: shuffle(deck), hand: [], trash: [], championZone: [],
      runeDeck: shuffle(runeDeck), runesBoard: [], score: 0, xp: 0,
      ready: false, mulliganTaken: false, firstTurnDone: false,
    };
    const fields = supplied.filter(c=>c.type==='Battlefield').slice(0,3);
    const three = fields.length ? fields : battlefieldPool.slice(idx * 3, idx * 3 + 3);
    const chosen = three[crypto.getRandomValues(new Uint32Array(1))[0] % three.length];
    s.battlefields.push({ code: chosen.code, name: chosen.name, ...(chosen.imageUrl ? { imageUrl: chosen.imageUrl } : {}), controllerId: null, units: [] });
    log(s, `${p.name} brought battlefield: ${chosen.name} (offered: ${three.map((b) => b.name).join(', ')})`);
  });
  return s;
}

export function setLegend(s: GameState, userId: string, code: string): string | null {
  const def = cardDef(code);
  if (!def || def.type !== 'Legend') return 'Pick a Legend card.';
  const p = s.players[userId];
  if (!p) return 'Not in this game.';
  if(s.status!=='setup'||p.ready||p.championZone.length)return 'Legend selection is closed.';
  p.legendCode = code; p.legendName = def.name;
  log(s, `${p.name} pledged Legend: ${def.name}.`);
  return null;
}

export function takeMulligan(s: GameState, userId: string, replaceIids: string[]): string | null {
  const p = s.players[userId];
  if (!p || s.status !== 'setup') return 'Not in setup.';
  if (p.mulliganTaken || p.ready) return 'Mulligan is closed.';
  if (replaceIids.length > 2) return 'You may replace at most two cards.';
  const replaced = p.hand.filter((u) => replaceIids.includes(u.iid));
  if (replaced.length !== replaceIids.length) return 'Unknown card in mulligan.';
  if (p.mainDeck.length < replaced.length) return 'Not enough cards to replace those cards.';
  p.hand = p.hand.filter((u) => !replaceIids.includes(u.iid));
  for (let i = 0; i < replaced.length; i++) {
    const c = p.mainDeck.shift();
    if (c) p.hand.push(c);
  }
  p.mainDeck.push(...shuffle(replaced));
  p.mulliganTaken = true;
  log(s, `${p.name} replaced ${replaced.length} card${replaced.length === 1 ? '' : 's'} (mulligan).`);
  return null;
}

export function readyUp(s: GameState, userId: string): string | null {
  const p = s.players[userId];
  if (!p || s.status !== 'setup') return 'Not in setup.';
  if(!p.hand.length && !p.mulliganTaken)drawCards(s,userId,OPENING_HAND);
  p.ready = true;
  log(s, `${p.name} is ready.`);
  const all = Object.values(s.players);
  if (all.every((x) => x.ready)) {
    s.status = 'playing';
    s.turn = 1;
    s.firstPlayerId = all[crypto.getRandomValues(new Uint32Array(1))[0] % all.length].userId;
    s.activePlayer = s.firstPlayerId;
    log(s, `Random first player: ${s.players[s.activePlayer].name}.`);
    beginTurn(s);
  }
  return null;
}

function drawCards(s: GameState, userId: string, n: number): void {
  const p = s.players[userId];
  for (let i = 0; i < n; i++) {
    const c = p.mainDeck.shift();
    if (c) p.hand.push(c);
    else log(s, `${p.name} cannot draw — deck empty.`);
  }
}

export function beginTurn(s: GameState): void {
  // Phase 1-3: Awaken, Beginning (hold scoring), Channel — then Draw, then Main.
  const me = s.players[s.activePlayer];
  // Awaken: ready everything I control — units at battlefields AND at my base.
  me.runesBoard.forEach((r) => { r.exhausted = false; });
  me.base.forEach((u) => { u.exhausted = false; });
  me.legendExhausted = false;
  s.spellsPlayed = {};
  for (const player of Object.values(s.players)) player.fanfare = [];
  for (const bf of s.battlefields) for (const u of bf.units) if (u.ownerId === s.activePlayer) u.exhausted = false;
  log(s, `— Turn ${s.turn}: ${me.name}'s Awaken Phase — everything readies.`);
  // Beginning: score holds (+ Hunt XP), once per battlefield.
  let held = 0;
  s.battlefields.forEach((bf, i) => {
    if (bf.controllerId === s.activePlayer) {
      bf.controllerId = playerUnitsAt(s, i, s.activePlayer).length > 0 ? s.activePlayer : null; // control requires a unit there
    }
    if (bf.controllerId === s.activePlayer) {
      held++;
      bf.units.filter((u) => u.ownerId === s.activePlayer).forEach((u) => {
        const kw = cardDef(u.code)?.kw;
        if (kw?.hunt) { me.xp += kw.hunt; log(s, `${u.name} [Hunt ${kw.hunt}] — ${me.name} gains ${kw.hunt} XP.`); }
      });
    }
  });
  if (held) {
    me.score += held;
    log(s, `${me.name} holds ${held} battlefield${held === 1 ? '' : 's'}: +${held} point${held === 1 ? '' : 's'} (score ${me.score}).`);
    checkWin(s);
  }
  // Channel: 2 runes — 3 on your first turn if you went second (last player).
  const channelCount = !me.firstTurnDone && s.activePlayer !== s.firstPlayerId ? 3 : 2;
  me.firstTurnDone = true;
  for (let i = 0; i < channelCount && me.runeDeck.length; i++) {
    const r = me.runeDeck.shift() as { code: string; name: string; domain: string };
    me.runesBoard.push({ iid: crypto.randomUUID(), code: r.code, name: r.name, domain: r.domain, exhausted: false });
  }
  log(s, `${me.name} channels ${channelCount} runes.`);
  // Draw phase: draw 1.
  drawCards(s, s.activePlayer, 1);
  s.phase = 'main';
  log(s, `${me.name}'s Main Phase.`);
}

export function endTurn(s: GameState, userId: string): string | null {
  if (s.status !== 'playing' || s.phase !== 'main' || s.activePlayer !== userId) return 'Not your turn.';
  if (s.chain.length > 0) return 'The Chain must resolve before the turn can end — everyone passes Priority first.';
  if (s.showdown) return 'The showdown must resolve before the turn can end — pass Focus first.';
  // Ending Phase: every unit on the board heals, rune pools empty, pass turn.
  // (Runes do NOT ready here — they ready in the controller's own Awaken Phase.)
  // Temporary spell effects expire: buffs, granted Shield and Stun end.
  const clearTemp = (u: GameUnit) => { u.damage = 0; u.buffT = 0; u.shieldT = 0; u.stunned = false; u.tankT = false; u.assaultT = 0; u.cantMove = false; u.mightSetT = undefined; u.preventT = undefined; };
  for (const bf of s.battlefields) bf.units.forEach(clearTemp);
  Object.values(s.players).forEach((p) => {
    p.base.forEach(clearTemp);
    p.hand.forEach((u) => { u.damage = 0; u.buffT = 0; u.shieldT = 0; u.stunned = false; });
    p.championZone.forEach(clearTemp);
  });
  resetConquered(s);
  log(s, `${s.players[userId].name}'s Ending Phase — all units heal, pools empty.`);
  s.turn++;
  s.activePlayer = Object.keys(s.players).find((id) => id !== userId) || userId;
  beginTurn(s);
  return null;
}

/** Pay a card's cost with the player's runes: exhaust ready runes for Energy,
 *  then recycle runes of the card's domains for each Power symbol. */
function autoPay(s: GameState, p: GamePlayer, def: CardDef): string | null {
  const energyNeeded = def.energy ?? 0;
  const powerNeeded = def.power ?? 0;
  const payDomains = def.domains.filter((d) => BASIC_RUNES.includes(d));
  const ready = p.runesBoard.filter((r) => !r.exhausted);
  if (ready.length < energyNeeded) return `Need ${energyNeeded} Energy — only ${ready.length} ready runes. (Runes ready in your Awaken Phase.)`;
  const exhaustedOrder = ready.slice(0, energyNeeded);
  // Power: recycled runes may be ready or already exhausted this payment.
  const pool = [...p.runesBoard]; // all on-board runes can be recycled
  const recycle: RuneOnBoard[] = [];
  for (let i = 0; i < powerNeeded; i++) {
    const r = pool.find((x) => payDomains.includes(x.domain) && !recycle.includes(x));
    if (!r) return `Need ${powerNeeded} ${payDomains.join('/')} Power — not enough matching runes on board.`;
    recycle.push(r);
  }
  exhaustedOrder.forEach((r) => { r.exhausted = true; });
  recycle.forEach((r) => {
    p.runesBoard = p.runesBoard.filter((x) => x.iid !== r.iid);
    p.runeDeck.push({ code: r.code, name: r.name, domain: r.domain }); // recycled rune goes to the bottom of the rune deck
  });
  return null;
}

/** Find a unit anywhere on the board (battlefields or bases) with a remover. */
function locateUnit(s: GameState, iid: string): { u: GameUnit; remove: () => void; fromBf: number | null; ownerId: string } | null {
  for (let i = 0; i < s.battlefields.length; i++) {
    const idx = s.battlefields[i].units.findIndex((x) => x.iid === iid);
    if (idx >= 0) {
      const bf = s.battlefields[i];
      return {
        u: bf.units[idx], fromBf: i, ownerId: bf.units[idx].ownerId,
        remove: () => { bf.units = bf.units.filter((x) => x.iid !== iid); },
      };
    }
  }
  for (const p of Object.values(s.players)) {
    const idx = p.base.findIndex((x) => x.iid === iid);
    if (idx >= 0) {
      const base = p.base;
      return { u: base[idx], fromBf: null, ownerId: p.userId, remove: () => { base.splice(base.findIndex((x) => x.iid === iid), 1); } };
    }
  }
  return null;
}

function killUnit(s: GameState, loc: NonNullable<ReturnType<typeof locateUnit>>): void {
  loc.remove();
  const owner = s.players[loc.ownerId];
  owner.trash.push(loc.u);
  log(s, `${loc.u.name} dies.`);
  // Cleanup: a dying unit's damage goes with it — every unit heals.
  for (const bf of s.battlefields) bf.units.forEach((u) => { u.damage = 0; });
  Object.values(s.players).forEach((p) => p.base.forEach((u) => { u.damage = 0; }));
  if (loc.fromBf !== null) updateControl(s, loc.fromBf);
}

function resolveSpell(s: GameState, userId: string, def: CardDef, target: GameUnit | undefined, extras?: { bfIdx?: number | null; discardIid?: string; chainTarget?: ChainItem }): void {
  const p = s.players[userId];
  for (const fx of def.fx || []) {
    const needsT = ['dmg', 'kill', 'banish', 'buff', 'shield', 'stun', 'heal', 'ready', 'assault', 'tank', 'moveHome', 'move', 'mightSet', 'mightDouble', 'prevent', 'banishThenReturn', 'banishOrBounce', 'killLow', 'dmgFromShield', 'debuffPerExhausted', 'buffPerTags'].includes(fx.k);
    if (needsT && !target) continue;
    switch (fx.k) {
      case 'dmg': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        if (fx.dom && !(cardDef(loc.u.code)?.domains || []).includes(fx.dom)) { log(s, `${loc.u.name} is not ${fx.dom} — no effect.`); break; }
        const n = fx.n ?? 0;
        applyDamage(s, loc.u, n);
        log(s, `${def.name} deals ${n} damage to ${loc.u.name}.`);
        if (loc.u.damage >= effectiveMight(loc.u, loc.ownerId !== userId)) killUnit(s, loc);
        break;
      }
      case 'kill': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        if (fx.dom && !(cardDef(loc.u.code)?.domains || []).includes(fx.dom)) { log(s, `${loc.u.name} is not ${fx.dom} — no effect.`); break; }
        if (fx.gear) {
          loc.remove();
          s.players[loc.ownerId].trash.push(loc.u);
          log(s, `${def.name} kills the gear ${loc.u.name}.`);
        } else {
          log(s, `${def.name} kills ${loc.u.name}.`);
          killUnit(s, loc);
        }
        break;
      }
      case 'banish': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        if (fx.dom && !(cardDef(loc.u.code)?.domains || []).includes(fx.dom)) { log(s, `${loc.u.name} is not ${fx.dom} — no effect.`); break; }
        loc.remove();
        s.players[loc.ownerId].trash.push(loc.u);
        log(s, `${def.name} banishes ${loc.u.name}.`);
        if (loc.fromBf !== null) updateControl(s, loc.fromBf);
        break;
      }
      case 'banishThenReturn': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        const owner = s.players[loc.ownerId];
        loc.remove();
        loc.u.damage = 0; loc.u.exhausted = false;
        owner.base.push(loc.u);
        log(s, `${def.name} banishes ${loc.u.name}, then it returns to ${owner.name}'s base.`);
        if (loc.fromBf !== null) updateControl(s, loc.fromBf);
        break;
      }
      case 'banishOrBounce': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        if (effectiveMight(loc.u, loc.ownerId !== userId) <= (fx.n ?? 3)) {
          loc.remove();
          s.players[loc.ownerId].trash.push(loc.u);
          log(s, `${def.name} banishes ${loc.u.name} (Might ${fx.n} or less).`);
          if (loc.fromBf !== null) updateControl(s, loc.fromBf);
        } else {
          loc.remove();
          s.players[loc.ownerId].hand.push(loc.u);
          log(s, `${def.name} returns ${loc.u.name} to its owner's hand (too strong to banish).`);
          if (loc.fromBf !== null) updateControl(s, loc.fromBf);
        }
        break;
      }
      case 'killLow': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        if (effectiveMight(loc.u, loc.ownerId !== userId) > (fx.n ?? 3)) { log(s, `${loc.u.name} has more than ${fx.n} Might — it survives.`); break; }
        log(s, `${def.name} kills ${loc.u.name} (Might ${fx.n} or less).`);
        killUnit(s, loc);
        break;
      }
      case 'killAll': {
        const all = [...s.battlefields.flatMap((b) => b.units.map((u) => ({ u, b: b.units }))), ...Object.values(s.players).flatMap((pl) => pl.base.map((u) => ({ u, b: pl.base })))]
          .filter((x) => x.u.ownerId !== undefined);
        for (const { u, b } of all) {
          const loc = locateUnit(s, u.iid);
          if (!loc) continue;
          log(s, `${def.name} kills ${u.name}.`);
          killUnit(s, loc);
        }
        break;
      }
      case 'bounceAll': {
        for (const pl of Object.values(s.players)) {
          for (const u of [...pl.base]) {
            const loc = locateUnit(s, u.iid);
            if (!loc) continue;
            loc.remove();
            pl.hand.push(loc.u);
            log(s, `${def.name} returns ${u.name} to ${pl.name}'s hand.`);
          }
        }
        for (const bf of s.battlefields) {
          for (const u of [...bf.units]) {
            const loc = locateUnit(s, u.iid);
            if (!loc) continue;
            loc.remove();
            s.players[loc.ownerId].hand.push(loc.u);
            log(s, `${def.name} returns ${u.name} to ${s.players[loc.ownerId].name}'s hand.`);
          }
          updateControl(s, s.battlefields.indexOf(bf));
        }
        break;
      }
      case 'buff': {
        if (!target) break;
        target.buffT += fx.n ?? 0;
        log(s, `${def.name} gives ${target.name} ${fx.n && fx.n > 0 ? '+' : ''}${fx.n ?? 0} Might this turn.`);
        break;
      }
      case 'shield': {
        if (!target) break;
        target.shieldT += fx.n ?? 0;
        log(s, `${def.name} gives ${target.name} Shield ${fx.n} this turn.`);
        break;
      }
      case 'stun': {
        if (!target) break;
        target.stunned = true;
        log(s, `${def.name} stuns ${target.name} — it deals no combat damage this turn.`);
        break;
      }
      case 'heal': {
        if (!target) break;
        target.damage = 0;
        log(s, `${def.name} heals ${target.name} fully.`);
        break;
      }
      case 'ready': {
        if (!target) break;
        target.exhausted = false;
        target.cantMove = !!fx.cantMove;
        log(s, `${def.name} readies ${target.name}.${fx.cantMove ? " It can't move this turn." : ''}`);
        break;
      }
      case 'fanfare':
        (p.fanfare ??= []).push(3);
        break;
      case 'redraw': {
        const players=Object.values(s.players);
        for (const player of players) player.trash.push(...player.hand.splice(0));
        for (const player of players) drawCards(s,player.userId,4);
        break;
      }
      case 'catalyst': {
        const runes=p.runeDeck.splice(0,2);
        for (const r of runes) p.runesBoard.push({...r,iid:crypto.randomUUID(),exhausted:true});
        if(runes.length<2) drawCards(s,userId,1);
        break;
      }
      case 'destroyGear': {
        const board=[...Object.values(s.players).flatMap(player=>player.base),...s.battlefields.flatMap(b=>b.units)];
        for (const u of board.filter(c=>cardDef(c.code)?.type==='Gear')) {
          const loc=locateUnit(s,u.iid);
          if (loc) killUnit(s,loc);
        }
        break;
      }
      case 'enemyBlast': {
        const field=extras?.bfIdx!=null?s.battlefields[extras.bfIdx]:null;
        if(!field) break;
        const enemies=field.units.filter(u=>u.ownerId!==userId && cardDef(u.code)?.type!=='Gear');
        for(const u of enemies) applyDamage(s,u,fx.n ?? 0);
        const lethal=enemies.filter(u=>u.damage>=effectiveMight(u,field.controllerId===u.ownerId));
        for(const u of lethal){
          const loc=locateUnit(s,u.iid);
          if(loc) killUnit(s,loc);
        }
        break;
      }
      case 'readyAll': {
        const mine = [...p.base, ...s.battlefields.flatMap((b) => b.units)].filter((u) => u.ownerId === userId && cardDef(u.code)?.type!=='Gear');
        mine.forEach((u) => { u.exhausted = false; u.buffT += fx.n ?? 0; });
        log(s, `${def.name} readies ${p.name}'s units.`);
        break;
      }
      case 'aoeShield': {
        const bf = extras?.bfIdx != null ? s.battlefields[extras.bfIdx] : null;
        if (!bf) break;
        bf.units.filter((u) => u.ownerId === userId).forEach((u) => { u.shieldT += fx.n ?? 0; });
        log(s, `${def.name} gives friendly units at ${bf.name} Shield ${fx.n} this turn.`);
        break;
      }
      case 'aoeDmgBF': {
        const bf = extras?.bfIdx != null ? s.battlefields[extras.bfIdx] : null;
        if (!bf || !bf.units.length) break;
        const share = Math.floor((fx.n ?? 0) / bf.units.length);
        let rem = (fx.n ?? 0) - share * bf.units.length;
        for (const u of bf.units) {
          const dmg = share + (rem-- > 0 ? 1 : 0);
          applyDamage(s, u, dmg);
          log(s, `${def.name} deals ${dmg} damage to ${u.name}.`);
        }
        const dead = bf.units.filter((u) => u.damage >= effectiveMight(u, u.ownerId !== userId));
        for (const u of dead) {
          const loc = locateUnit(s, u.iid);
          if (loc) killUnit(s, loc);
        }
        break;
      }
      case 'aoeDmgBases': {
        for (const pl of Object.values(s.players)) {
          for (const u of [...pl.base]) {
            const loc = locateUnit(s, u.iid);
            if (!loc) continue;
            applyDamage(s, u, fx.n ?? 0);
            log(s, `${def.name} deals ${fx.n} damage to ${u.name} at ${pl.name}'s base.`);
            if (u.damage >= effectiveMight(u, false)) killUnit(s, loc);
          }
        }
        break;
      }
      case 'tank': {
        if (!target) break;
        target.tankT = true;
        log(s, `${def.name} gives ${target.name} [Tank] this turn.`);
        break;
      }
      case 'assault': {
        if (!target) break;
        const n = fx.nFromMight ? effectiveMight(target, false) : (fx.n ?? 0);
        target.assaultT += n;
        log(s, `${def.name} gives ${target.name} [Assault ${n}] this turn.`);
        break;
      }
      case 'mightSet': {
        if (!target) break;
        target.mightSetT = fx.n ?? 0;
        log(s, `${def.name} sets ${target.name}'s base Might to ${fx.n} this turn.`);
        break;
      }
      case 'mightDouble': {
        if (!target) break;
        const base = target.mightSetT !== undefined ? target.mightSetT : (cardDef(target.code)?.might ?? 0);
        target.mightSetT = base * 2;
        log(s, `${def.name} doubles ${target.name}'s Might this turn (now ${target.mightSetT}).`);
        break;
      }
      case 'prevent': {
        if (!target) break;
        target.preventT = (target.preventT || 0) + (fx.n ?? 0);
        log(s, `${def.name} prevents the next ${fx.n} damage that would be dealt to ${target.name} this turn.`);
        break;
      }
      case 'tokenUnits': {
        const n = fx.n ?? 1;
        const might = fx.might ?? 1;
        for (let i = 0; i < n; i++) {
          p.base.push({ iid: crypto.randomUUID(), code: 'token-recruit', name: `Recruit (${might})`, ownerId: userId, damage: 0, exhausted: true, stunned: false, buffT: 0, shieldT: 0, mightSetT: might, tankT: false, assaultT: 0, cantMove: false });
        }
        log(s, `${def.name} plays ${n} ${might} Might token unit(s) to ${p.name}'s base.`);
        break;
      }
      case 'drawPerBf': {
        const mine = s.battlefields.filter((b) => b.controllerId === userId).length;
        drawCards(s, userId, 1 + mine);
        log(s, `${def.name} draws 1 + ${mine} for controlled battlefields.`);
        break;
      }
      case 'debuffPerExhausted': {
        if (!target) break;
        const n = -Object.values(s.players).filter((pl) => pl.userId === userId).flatMap((pl) => [...pl.base, ...pl.runesBoard]).filter((x) => x.exhausted).length;
        target.buffT += n;
        log(s, `${def.name} gives ${target.name} ${n} Might this turn (${Math.abs(n)} exhausted units).`);
        break;
      }
      case 'buffPerTags': {
        if (!target) break;
        target.buffT += fx.n ?? 0;
        log(s, `${def.name} gives ${target.name} +${fx.n} Might this turn.`);
        break;
      }
      case 'dmgFromShield': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        const source = Object.values(s.players).flatMap((pl) => [...pl.base, ...s.battlefields.flatMap((b) => b.units)]).find((u) => u.ownerId === userId && (u.shieldT || 0) > 0);
        if (!source) { log(s, `${def.name} finds no shielded friendly unit — no damage.`); break; }
        const n = source.shieldT;
        applyDamage(s, loc.u, n);
        log(s, `${def.name} deals ${n} damage (from ${source.name}'s Shield) to ${loc.u.name}.`);
        if (loc.u.damage >= effectiveMight(loc.u, loc.ownerId !== userId)) killUnit(s, loc);
        break;
      }
      case 'move': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        const owner = s.players[loc.ownerId];
        const dest = extras?.bfIdx != null ? s.battlefields[extras.bfIdx] : null;
        loc.remove();
        if (dest) { dest.units.push(loc.u); log(s, `${def.name} moves ${loc.u.name} to ${dest.name}.`); }
        else { owner.base.push(loc.u); log(s, `${def.name} moves ${loc.u.name} to ${owner.name}'s base.`); }
        if (loc.fromBf !== null) updateControl(s, loc.fromBf);
        if (dest) updateControl(s, extras!.bfIdx!);
        break;
      }
      case 'bounce': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        loc.remove();
        s.players[loc.ownerId].hand.push(loc.u);
        log(s, `${def.name} returns ${loc.u.name} to ${s.players[loc.ownerId].name}'s hand.`);
        if (loc.fromBf !== null) updateControl(s, loc.fromBf);
        break;
      }
      case 'moveHome': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc || loc.fromBf === null) break;
        loc.remove();
        s.players[loc.ownerId].base.push(loc.u);
        log(s, `${def.name} moves ${loc.u.name} back to ${s.players[loc.ownerId].name}'s base.`);
        updateControl(s, loc.fromBf);
        break;
      }
      case 'discard': {
        const d = extras?.discardIid ? p.hand.find((u) => u.iid === extras.discardIid) : p.hand[0];
        if (d) {
          p.hand = p.hand.filter((u) => u.iid !== d.iid);
          p.trash.push(d);
          log(s, `${p.name} discards ${d.name}.`);
        }
        break;
      }
      case 'draw': {
        drawCards(s, userId, fx.n ?? 1);
        log(s, `${p.name} draws ${fx.n} card${(fx.n ?? 1) === 1 ? '' : 's'}.`);
        break;
      }
      case 'xp': {
        p.xp += fx.n ?? 0;
        log(s, `${p.name} gains ${fx.n} XP.`);
        break;
      }
      case 'channelEx': {
        const r = p.runeDeck.shift();
        if (r) {
          p.runesBoard.push({ iid: crypto.randomUUID(), code: r.code, name: r.name, domain: r.domain, exhausted: true });
          log(s, `${p.name} channels a rune exhausted.`);
        }
        break;
      }
      case 'counter': {
        // targetIid here is a Chain item id
        const chainTarget = (extras as unknown as { chainTarget?: ChainItem })?.chainTarget;
        if (!chainTarget) break;
        if (fx.minPower) {
          const tDef = cardDef(chainTarget.code);
          if ((tDef?.power ?? 0) < fx.minPower) { log(s, `${def.name} fails — ${chainTarget.name}'s Power cost is under ${fx.minPower}.`); break; }
        }
        if (fx.condSpell) {
          const anyOpp = Object.keys(s.players).some((id) => id !== userId && (s.spellsPlayed[id] || 0) > 0);
          if (!anyOpp) { log(s, `${def.name} fails — no opponent has played a spell this turn.`); break; }
        }
        s.chain = s.chain.filter((c) => c.id !== chainTarget.id);
        s.players[chainTarget.ownerId].trash.push({ iid: chainTarget.id, code: chainTarget.code, name: chainTarget.name, ownerId: chainTarget.ownerId, damage: 0, exhausted: false, stunned: false, buffT: 0, shieldT: 0, tankT: false, assaultT: 0, cantMove: false });
        log(s, `${def.name} counters ${chainTarget.name} — it does nothing.`);
        break;
      }
    }
  }
}

export function takeChampion(s: GameState, userId: string, code: string): string | null {
  const p = s.players[userId];
  if (!p || s.status !== 'setup') return 'Not in setup.';
  if (p.championZone.length) return 'Your Champion Zone is already filled.';
  if(p.ready)return 'Champion selection is closed.';
  const idx = p.mainDeck.findIndex((u) => u.code === code);
  if (idx === -1) return 'That card is not in your Main Deck.';
  const def = cardDef(code);
  if (!def || def.type !== 'Unit') return 'Your chosen champion must be a unit.';
  if(p.legendName && p.mainDeck.some(u=>eligible(p.legendName!,cardDef(u.code))) && !eligible(p.legendName,def))
    return 'Choose a champion matching your legend.';
  const [champ] = p.mainDeck.splice(idx, 1);
  p.championZone.push(champ);
  if(!p.hand.length)drawCards(s,userId,OPENING_HAND);
  log(s, `${p.name} sets their chosen champion face up: ${champ.name}.`);
  return null;
}

export function playCard(s: GameState, userId: string, iid: string, bfIdx: number | null, targetIid?: string | null, addCostIid?: string | null, discardIid?: string | null): string | null {
  if (s.status !== 'playing') return 'The game is not running.';
  const p = s.players[userId];
  let card = p.hand.find((u) => u.iid === iid);
  let fromChampion = false;
  if (!card) {
    card = p.championZone.find((u) => u.iid === iid);
    fromChampion = !!card;
  }
  if (!card) return 'That card is not in your hand or Champion Zone.';
  const def = cardDef(card.code);
  if (!def) return 'Unknown card.';

  // Playing window: own Main Phase (any card), showdown (Action/Reaction, Focus),
  // or answering the Chain (Reaction only, and only if you have Priority).
  let window: 'main' | 'showdown' | 'chain';
  if (s.chain.length > 0) {
    if (!s.awaiting.includes(userId)) return 'You are not waiting to act on the Chain.';
    if (!def.kw.reaction) return 'Only cards with [Reaction] can be played while something waits on the Chain.';
    window = 'chain';
  } else if (s.showdown) {
    if (s.showdown.focusId !== userId) return `Focus is with ${s.players[s.showdown.focusId]?.name}.`;
    if (!def.kw.action && !def.kw.reaction) return 'Only cards with [Action] or [Reaction] can be played during a showdown.';
    window = 'showdown';
  } else {
    if (s.status !== 'playing' || s.phase !== 'main') return 'You can play cards only in your Main Phase.';
    if (s.activePlayer !== userId) return 'Not your turn.';
    window = 'main';
  }

  const cost = `${def.energy ?? 0} Energy${def.power ? ` + ${def.power} ${def.domains.join('/')} Power` : ''}`;

  if (def.type === 'Unit') {
    const err = autoPay(s, p, def);
    if (err) return err;
    if (fromChampion) p.championZone = p.championZone.filter((u) => u.iid !== iid);
    else p.hand = p.hand.filter((u) => u.iid !== iid);
    card.exhausted = true; // rule: a unit enters play exhausted
    if (p.fanfare?.length) {
      drawCards(s,userId,p.fanfare.length);
      p.fanfare=p.fanfare.map(left=>left-1).filter(left=>left>0);
    }

    if (bfIdx !== null && s.battlefields[bfIdx]) {
      const bf = s.battlefields[bfIdx];
      const enemyThere = bf.units.some((u) => u.ownerId !== userId);
      bf.units.push(card);
      const needsShowdown = enemyThere || (!!bf.controllerId && bf.controllerId !== userId);
      if (window === 'showdown' && s.showdown) {
        // Joining the pending showdown/combat — no new showdown opens.
        log(s, `${p.name} plays ${def.name} to ${bf.name}.`);
        s.showdown.passed = 0; // a play resets the consecutive passes
      } else if (needsShowdown) {
        log(s, `${p.name} plays ${def.name} to ${bf.name} — a showdown begins!`);
        openShowdown(s, bfIdx, userId);
      } else {
        log(s, `${p.name} plays ${def.name} to ${bf.name}.`);
        if (bf.controllerId !== userId) takeControl(s, userId, bfIdx);
      }
    } else {
      log(s, `${p.name} plays ${def.name} to their base (cost ${cost}).`);
      p.base.push(card);
    }
    return null;
  }

  if (def.type === 'Spell') {
    if (!def.fx?.length) return `${def.name}'s effect is not implemented yet.`;
    let target: GameUnit | undefined;
    if (def.needUnit) {
      if (!targetIid) return `${def.name} needs a target unit — pick one on the board.`;
      const loc = locateUnit(s, targetIid);
      if (!loc) return 'That target is not on the board.';
      if (def.unitScope === 'friendly' && loc.ownerId !== userId) return `${def.name} needs a friendly unit.`;
      if (def.unitScope === 'enemy' && loc.ownerId === userId) return `${def.name} needs an enemy unit.`;
      if (def.fx.some((f) => f.bf) && loc.fromBf === null) return `${def.name} can only target a unit at a battlefield.`;
      const maxMight = def.fx.find((f) => f.maxMight)?.maxMight;
      if (maxMight !== undefined && effectiveMight(loc.u, false) > maxMight) return `${def.name} needs a unit with ${maxMight} Might or less.`;
      target = loc.u;
    }
    if (def.needBf && (bfIdx === null || !s.battlefields[bfIdx])) return `${def.name} needs a battlefield — pick one.`;
    if (def.addCost) {
      const loc = addCostIid ? locateUnit(s, addCostIid) : null;
      if (!loc || loc.ownerId !== userId) return `${def.name} requires exhausting a friendly unit as an additional cost.`;
      loc.u.exhausted = true;
      log(s, `${p.name} exhausts ${loc.u.name} to pay the additional cost.`);
    }
    const err = autoPay(s, p, def);
    if (err) return err;
    p.hand = p.hand.filter((u) => u.iid !== iid);
    // The spell goes on the Chain and waits — reactions may answer it (LIFO).
    const item: ChainItem = {
      id: crypto.randomUUID(), code: def.code, name: def.name, ownerId: userId,
      fx: def.fx, targetIid: targetIid || undefined, addCostIid: addCostIid || undefined,
      bfIdx: def.needBf ? bfIdx : undefined, discardIid: discardIid || undefined,
    };
    s.chain.push(item);
    s.spellsPlayed[userId] = (s.spellsPlayed[userId] || 0) + 1;
    log(s, `${p.name} plays ${def.name} (cost ${cost}) — it waits on the Chain.`);
    // Priority: the caster may add another Reaction first, then the other players.
    s.awaiting = [userId, ...Object.keys(s.players).filter((id) => id !== userId)];
    if (window === 'showdown' && s.showdown) s.showdown.passed = 0;
    return null;
  }

  if (def.type === 'Gear') {
    if (def.kw.deploy && (bfIdx===null || !s.battlefields[bfIdx])) return 'Deploy this gear at a battlefield.';
    const err = autoPay(s, p, def);
    if (err) return err;
    p.hand = p.hand.filter((u) => u.iid !== iid);
    card.exhausted = false; // rule: gear enters play ready
    if (def.kw.deploy && bfIdx !== null && s.battlefields[bfIdx]) {
      s.battlefields[bfIdx].units.push(card);
      log(s, `${p.name} deploys ${def.name} to ${s.battlefields[bfIdx].name}.`);
    } else {
      p.base.push(card);
      log(s, `${p.name} plays ${def.name} to their base (cost ${cost}).`);
    }
    if (!def.fx?.length) log(s, `(${def.name}'s ability is not implemented yet.)`);
    return null;
  }

  return `${def.name} is a ${def.type} — not playable yet.`;
}

const otherPlayer = (s: GameState, id: string): string =>
  Object.keys(s.players).find((x) => x !== id) || id;

/** Priority pass: everyone passing in a row resolves the newest Chain item (LIFO);
 *  in a showdown with no Chain, passing moves Focus to the other player. */
export function passPriority(s: GameState, userId: string): string | null {
  const inAwaiting = s.awaiting.includes(userId);
  const isFocus = !!s.showdown && s.showdown.focusId === userId && s.chain.length === 0;
  if (!inAwaiting && !isFocus) return 'You are not waiting to act.';
  if (inAwaiting) s.awaiting = s.awaiting.filter((x) => x !== userId);
  if (s.awaiting.length > 0) return null;
  if (s.chain.length > 0) {
    const item = s.chain[s.chain.length - 1];
    s.chain.pop();
    const owner = s.players[item.ownerId];
    const def = cardDef(item.code);
    log(s, `${item.name} resolves.`);
    let target: GameUnit | undefined;
    let chainTarget: ChainItem | undefined;
    if (def?.fx?.some((f) => f.k === 'counter')) {
      // A counter targets the newest spell still waiting on the Chain.
      chainTarget = s.chain[s.chain.length - 1];
      if (!chainTarget) log(s, `${item.name} fizzles — nothing is left on the Chain to counter.`);
    } else if (item.targetIid) {
      target = locateUnit(s, item.targetIid)?.u;
      if (!target) log(s, `${item.name}'s target is gone — it does nothing.`);
    }
    if (def && (target || chainTarget || !def.needUnit)) {
      resolveSpell(s, item.ownerId, { ...def, fx: item.fx }, target,
        { bfIdx: item.bfIdx ?? null, discardIid: item.discardIid, chainTarget });
    }
    owner.trash.push({ iid: item.id, code: item.code, name: item.name, ownerId: item.ownerId, damage: 0, exhausted: false, stunned: false, buffT: 0, shieldT: 0, tankT: false, assaultT: 0, cantMove: false });
    if (s.chain.length > 0) {
      // Older items are still waiting: Priority passes again, starting with the other player.
      s.awaiting = [otherPlayer(s, userId)];
    } else if (s.showdown) {
      advanceFocus(s);
    }
    checkWin(s);
    return null;
  }
  if (s.showdown) advanceFocus(s);
  return null;
}

function advanceFocus(s: GameState): void {
  const sd = s.showdown;
  if (!sd) return;
  sd.passed += 1;
  sd.focusId = otherPlayer(s, sd.focusId);
  if (sd.passed >= Object.keys(s.players).length) {
    const bf = s.battlefields[sd.bfIdx];
    const starterUnits = bf.units.filter((u) => u.ownerId === sd.starterId);
    const enemyUnits = bf.units.filter((u) => u.ownerId !== sd.starterId);
    log(s, `The showdown at ${bf.name} ends.`);
    if (enemyUnits.length) {
      resolveCombat(s, sd.bfIdx, sd.starterId);
    } else if (starterUnits.length) {
      takeControl(s, sd.starterId, sd.bfIdx);
    }
    s.showdown = null;
    s.awaiting = [];
  }
}

function openShowdown(s: GameState, bfIdx: number, starterId: string): void {
  const bf = s.battlefields[bfIdx];
  s.showdown = { bfIdx, starterId, focusId: starterId, passed: 0 };
  s.awaiting = [];
  log(s, `⚔ Showdown begins at ${bf.name} — Focus: ${s.players[starterId]?.name}.`);
}

/** Legend activated ability: [Action][>] cost: effect. Cost is exhausting the Legend (+ Energy). */
export function legendAbility(s: GameState, userId: string, targetIid?: string | null, discardIid?: string | null): string | null {
  if (s.status !== 'playing' || s.phase !== 'main' || s.activePlayer !== userId) return 'Not your turn.';
  const p = s.players[userId];
  if (!p.legendCode) return 'You have no Legend.';
  if (p.legendExhausted) return 'Your Legend is exhausted.';
  const def = cardDef(p.legendCode);
  if (!def?.act) return `${def?.name ?? 'Your Legend'}'s ability is not implemented yet.`;
  const costParts: string[] = [];
  if (def.act.exhaust) costParts.push('exhausting your Legend');
  if (def.act.energy) costParts.push(`${def.act.energy} Energy`);
  let target: GameUnit | undefined;
  if (def.act.needUnit) {
    if (!targetIid) return `${def.name}'s ability needs a target unit.`;
    const loc = locateUnit(s, targetIid);
    if (!loc) return 'That target is not on the board.';
    if (def.act.unitScope === 'friendly' && loc.ownerId !== userId) return 'That is not a friendly unit.';
    target = loc.u;
  }
  let discard: GameUnit | undefined;
  if (def.act.fx.some((f) => f.k === 'discard')) {
    discard = discardIid ? p.hand.find((u) => u.iid === discardIid) : p.hand[0];
    if (!discard) return 'Choose a card from your hand to discard.';
  }
  if (def.act.energy) {
    const err = autoPay(s, p, { energy: def.act.energy, power: 0, might: null, domains: [] } as unknown as CardDef);
    if (err) return err;
  }
  if (def.act.exhaust) p.legendExhausted = true;
  log(s, `${p.name} uses ${def.name}'s ability (cost: ${costParts.join(' + ') || 'none'}).`);
  resolveSpell(s, userId, { ...def, fx: def.act.fx }, target, { discardIid: discard?.iid });
  return null;
}

export function moveUnit(s: GameState, userId: string, iid: string, bfIdx: number | null): string | null {
  if (s.showdown) return "Units can't move while a showdown is happening.";
  if (s.status !== 'playing' || s.phase !== 'main') return 'You can move only in your Main Phase.';
  if (s.activePlayer !== userId) return 'Not your turn.';
  const p = s.players[userId];
  let unit: GameUnit | undefined = p.base.find((u) => u.iid === iid);
  let from: 'base' | number = 'base';
  if (!unit) {
    for (let i = 0; i < s.battlefields.length; i++) {
      const u = s.battlefields[i].units.find((x) => x.iid === iid && x.ownerId === userId);
      if (u) { unit = u; from = i; break; }
    }
  }
  if (!unit) return 'That unit is not on your board.';
  if (bfIdx!==null && !s.battlefields[bfIdx]) return 'Choose an existing battlefield.';
  if ((bfIdx===null && from==='base') || bfIdx===from) return 'Choose a different destination.';
  if (unit.exhausted) return `${unit.name} is exhausted — a unit's move costs an exhaust, so it moves once per turn.`;
  if (unit.cantMove) return `${unit.name} can't move this turn.`;
  unit.exhausted = true; // rule: a unit's own move costs an exhaust

  if (bfIdx === null) {
    if (from === 'base') return 'Already at your base.';
    const bf = s.battlefields[from as number];
    bf.units = bf.units.filter((u) => u.iid !== iid);
    p.base.push(unit);
    log(s, `${p.name} moves ${unit.name} back to their base.`);
    updateControl(s, from as number);
    return null;
  }
  const bf = s.battlefields[bfIdx];
  if (from === 'base') { p.base.splice(p.base.indexOf(unit), 1); }
  else { s.battlefields[from as number].units = s.battlefields[from as number].units.filter((u) => u.iid !== iid); updateControl(s, from as number); }
  const enemyThere = bf.units.some((u) => u.ownerId !== userId);
  bf.units.push(unit);
  if (bf.controllerId === userId || bf.units.every((u) => u.ownerId === userId)) {
    log(s, `${p.name} moves ${unit.name} to ${bf.name}.`);
    if (bf.controllerId !== userId) takeControl(s, userId, bfIdx);
  } else if (enemyThere) {
    log(s, `${p.name} moves ${unit.name} to ${bf.name} — enemy units there, combat begins!`);
    resolveCombat(s, bfIdx, userId);
  } else {
    // Non-combat showdown at an empty/uncontrolled battlefield: with no Action/Reaction
    // cards implemented, both players pass in a row and the mover takes control if
    // their units are the only ones there.
    log(s, `Showdown at ${bf.name} — both players pass.`);
    if (bf.units.every((u) => u.ownerId === userId)) takeControl(s, userId, bfIdx);
  }
  checkWin(s);
  return null;
}

function takeControl(s: GameState, userId: string, bfIdx: number): void {
  const bf = s.battlefields[bfIdx];
  if (bf.controllerId === userId) return;
  bf.controllerId = userId;
  const p = s.players[userId];
  if (!conqueredThisTurn(s, bfIdx)) {
    p.score += 1;
    log(s, `${p.name} CONQUERS ${bf.name}: +1 point (score ${p.score}).`);
    bf.units.filter((u) => u.ownerId === userId).forEach((u) => {
      const kw = cardDef(u.code)?.kw;
      if (kw?.hunt) { p.xp += kw.hunt; log(s, `${u.name} [Hunt ${kw.hunt}] — ${p.name} gains ${kw.hunt} XP.`); }
    });
    markConquered(s, bfIdx);
    checkWin(s);
  }
}

// once-per-turn-per-battlefield conquer tracking
interface WithConquered { conquered?: Record<number, string> }
function markConquered(s: GameState, bfIdx: number): void {
  const w = s as GameState & WithConquered;
  w.conquered = w.conquered || {};
  w.conquered[bfIdx] = s.activePlayer;
}
function conqueredThisTurn(s: GameState, bfIdx: number): boolean {
  const w = s as GameState & WithConquered;
  return w.conquered?.[bfIdx] !== undefined;
}
function resetConquered(s: GameState): void {
  (s as GameState & WithConquered).conquered = {};
}
function updateControl(s: GameState, bfIdx: number): void {
  const bf = s.battlefields[bfIdx];
  if (bf.units.length === 0) bf.controllerId = null;
}

export function resolveCombat(s: GameState, bfIdx: number, attackerId: string): void {
  const bf = s.battlefields[bfIdx];
  const atk = playerUnitsAt(s, bfIdx, attackerId).filter((u) => !u.stunned);
  const def = bf.units.filter((u) => u.ownerId !== attackerId);
  const defenderId = def[0]?.ownerId;
  if (!defenderId) return;
  const atkMight = atk.reduce((a, u) => a + effectiveMight(u, false) + assaultBonus(u), 0);
  const defMight = def.reduce((a, u) => a + effectiveMight(u, true), 0);
  log(s, `Combat at ${bf.name}: attacker ${s.players[attackerId].name} ${atkMight} Might vs defender ${s.players[defenderId].name} ${defMight} Might.`);

  // Assign damage: attacker first, lethal-first; Tank units must be assigned first.
  const assign = (dmg: number, targets: GameUnit[], defending: boolean): void => {
    const order = [...targets.filter((u) => cardDef(u.code)?.kw.tank || u.tankT), ...targets.filter((u) => !(cardDef(u.code)?.kw.tank || u.tankT))];
    let left = dmg;
    for (const t of order) {
      if (left <= 0) break;
      const need = effectiveMight(t, defending) - t.damage;
      const give = Math.min(need, left); // must give lethal before moving on (Tank first)
      applyDamage(s, t, give);
      left -= give;
    }
  };
  assign(atkMight, def, true);   // attacker splits among defenders
  assign(defMight, atk, false);  // defender splits among attackers
  log(s, `Damage dealt simultaneously.`);

  // Deaths: damage >= Might (checked with defender bonuses, since Might "as it is now").
  const survivors: GameUnit[] = [];
  const deadByOwner: Record<string, GameUnit[]> = {};
  for (const u of bf.units) {
    if (u.damage >= effectiveMight(u, u.ownerId !== attackerId)) {
      (deadByOwner[u.ownerId] = deadByOwner[u.ownerId] || []).push(u);
    } else survivors.push(u);
  }
  bf.units = survivors;
  const pAtk = s.players[attackerId];
  const pDef = s.players[defenderId];
  for (const [owner, dead] of Object.entries(deadByOwner)) {
    const ownerPlayer = owner === attackerId ? pAtk : pDef;
    ownerPlayer.trash.push(...dead);
    dead.forEach((u) => log(s, `${u.name} dies.`));
  }
  // Combat cleanup: every unit on the board heals.
  for (const b of s.battlefields) b.units.forEach((u) => { u.damage = 0; });
  log(s, `Combat cleanup — all units heal.`);

  // Control: side with surviving units takes/holds the battlefield.
  const atkLeft = playerUnitsAt(s, bfIdx, attackerId);
  const defLeft = bf.units.filter((u) => u.ownerId !== attackerId);
  if (atkLeft.length && !defLeft.length && bf.controllerId !== attackerId) {
    bf.controllerId = attackerId;
    pAtk.score += 1;
    log(s, `${pAtk.name} CONQUERS ${bf.name}: +1 point (score ${pAtk.score}).`);
    atkLeft.forEach((u) => {
      const kw = cardDef(u.code)?.kw;
      if (kw?.hunt) { pAtk.xp += kw.hunt; log(s, `${u.name} [Hunt ${kw.hunt}] — ${pAtk.name} gains ${kw.hunt} XP.`); }
    });
    markConquered(s, bfIdx);
  } else if (!atkLeft.length && !defLeft.length) {
    bf.controllerId = null;
    log(s, `Everyone died — ${bf.name} is uncontrolled.`);
  } else if (defLeft.length) {
    log(s, `${pDef.name} defends ${bf.name}.`);
  }
  checkWin(s);
}

export function checkWin(s: GameState): void {
  if (s.status !== 'playing') return;
  for (const p of Object.values(s.players)) {
    if (p.score >= VICTORY_SCORE) {
      s.status = 'gameover';
      s.winnerId = p.userId;
      log(s, `★ ${p.name} wins with ${p.score} points (Victory Score ${VICTORY_SCORE})!`);
      return;
    }
  }
}
