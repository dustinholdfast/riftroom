import { equipPrice, additionalMight } from '../equipment';
import { planPayment, energyCost, powerGear } from '../resources';
import { canCross, copies, isTank } from '../combat';
import { combat, might, isFighter } from '../combat';
import { rules, choices, validateChoices } from '../advanced';
// Riftbound rules engine (Core Rules rev 2026-10-09) for Riftground.
// Implemented: 6-phase turn structure (Awaken, Beginning+hold scoring, Channel,
// Draw, Main, Ending+heal+pool clear), rune payment (exhaust=Energy, recycle=
// Power of the rune's domain, recycled rune goes to the bottom of the rune deck),
// unit play with auto-pay, unit movement, non-combat showdowns (empty battlefield
// takeover = conquer), combat (Might totals, Assault/Tank/Shield keywords,
// simultaneous damage, lethal-first assignment, Tank order), combat cleanup +
// global heal, Hunt XP on conquer/hold, Victory Score 8.
// See src/support.ts for the boundary between automated and manual effects.
import cardDb from '../../data/cards.json';
import { applyEffects } from '../spells';
import { banned, eligible, markedChampion } from '../validation';

export interface CardDef {
  code: string;
  name: string;
  subtitle?: string;
  fullName?: string;
  set?: string;
  type: string;
  energy: number | null;
  power: number | null;
  extraPower?: number;
  might: number | null;
  domains: string[];
  kw: {
    hunt?: number;
    assault?: number;
    tank?: boolean;
    shield?: number;
    deploy?: boolean;
    action?: boolean;
    reaction?: boolean;
  };
  fx?: {
    k: string;
    n?: number;
    bf?: boolean;
    dom?: string | null;
    scope?: string;
    minPower?: number;
    condSpell?: boolean;
    gear?: boolean;
    cantMove?: boolean;
    maxMight?: number;
    might?: number;
    nFromMight?: boolean;
  }[];
  needUnit?: boolean;
  unitScope?: string;
  needBf?: boolean;
  addCost?: boolean;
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
  iid: string;
  code: string;
  name: string;
  imageUrl?: string;
  ownerId: string;
  damage: number;
  exhausted: boolean;
  stunned: boolean;
  buffT: number;
  shieldT: number; // temporary until end of turn (spells)
  returnTo?: string;
  attached?: string;
  equipmentMight?: number;
  equipment?: string[];
  attachedTurn?: number;
  banishedWith?: string;
  conqueredTurn?: number;
  empowered?: boolean;
  restoreEmpower?: boolean;
  ganking?: boolean;
  buff?: boolean;
  bonus?: number;
  tokenMight?: number;
  rescue?: boolean;
  fragile?: boolean;
  temporary?: boolean;
  doubleDamage?: number;
  originalOwner?: string;
  mightSetT?: number;
  preventT?: number;
  tankT: boolean;
  assaultT: number;
  cantMove: boolean;
}
export interface ChainItem {
  equipIid?: string;
  trigger?: 'Weaponmaster' | 'Quick-Draw' | 'Zero Drive';
  id: string;
  code: string;
  name: string;
  ownerId: string;
  fx: {
    k: string;
    n?: number;
    bf?: boolean;
    dom?: string | null;
    scope?: string;
    minPower?: number;
    condSpell?: boolean;
    gear?: boolean;
    cantMove?: boolean;
  }[];
  originalOwner?: string;
  chainId?: string;
  amount?: number;
  selected?: string[];
  legion?: boolean;
  targetIid?: string;
  addCostIid?: string;
  bfIdx?: number | null;
  discardIid?: string;
}
export interface Showdown {
  bfIdx: number;
  starterId: string;
  focusId: string;
  passed: number;
}
export interface RuneOnBoard {
  iid: string;
  code: string;
  name: string;
  domain: string;
  exhausted: boolean;
}
export interface GamePlayer {
  preferredChampion?: string;
  userId: string;
  name: string;
  legendCode: string | null;
  legendName: string | null;
  legendExhausted: boolean;
  base: GameUnit[];
  mainDeck: GameUnit[];
  hand: GameUnit[];
  trash: GameUnit[];
  championZone: GameUnit[];
  runeDeck: { code: string; name: string; domain: string }[];
  runesBoard: RuneOnBoard[];
  score: number;
  xp: number;
  ready: boolean;
  mulliganTaken: boolean;
  firstTurnDone: boolean;
  mines?: { field: number; n: number }[];
  banished?: GameUnit[];
  nextBuff?: boolean;
  friendlyDied?: boolean;
  readyEntry?: boolean;
  buffBonus?: number;
  played?: number;
  fanfare?: number[];
}
export interface Battlefield {
  code: string;
  name: string;
  imageUrl?: string;
  controllerId: string | null;
  units: GameUnit[];
}
export interface GameState {
  impacts?: { id: string; iid: string; name: string; delta: number }[];
  status: 'setup' | 'playing' | 'gameover';
  phase: Phase;
  turn: number;
  activePlayer: string;
  firstPlayerId: string;
  winnerId: string | null;
  battlefields: Battlefield[];
  players: Record<string, GamePlayer>;
  log: { t: number; text: string }[];
  chain: ChainItem[];
  showdown: Showdown | null;
  awaiting: string[]; // players who may act on the chain before the newest item resolves
  decisions?: Decision[];
  pendingPass?: string;
  savedUnits?: string[];
  extraTurns?: string[];
  fog?: boolean;
  fragile?: boolean;
  spellsPlayed: Record<string, number>;
  /** Transient per-turn bot budget (plays/moves this turn) — reset whenever the turn number changes. */
  botTurn?: { turn: number; plays: number; moves: number };
}
export type ZoneName = 'hand' | 'deck' | 'trash' | 'battlefield';

const mkUnit = (c: CardDef, ownerId: string): GameUnit => ({
  iid: crypto.randomUUID(),
  code: c.code,
  name: c.name,
  ...(c.imageUrl ? { imageUrl: c.imageUrl } : {}),
  ownerId,
  damage: 0,
  exhausted: false,
  stunned: false,
  buffT: 0,
  shieldT: 0,
  tankT: false,
  assaultT: 0,
  cantMove: false,
});
const log = (s: GameState, text: string) => {
  s.log.push({ t: Date.now(), text });
  if (s.log.length > 150) s.log.splice(0, s.log.length - 150);
};
const shuffle = <T>(a: T[]): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const unitsAt = (s: GameState, bfIdx: number): GameUnit[] => s.battlefields[bfIdx]?.units ?? [];
const playerUnitsAt = (s: GameState, bfIdx: number, userId: string): GameUnit[] =>
  unitsAt(s, bfIdx).filter((u) => isUnit(u) && u.ownerId === userId);

/** Effective Might: base + Shield keyword/temp while defending at a battlefield + temp buffs. */
export function effectiveMight(u: GameUnit, defending: boolean): number {
  return might(u, defending, cardDef);
}
// Only public board events. Keep combat hits visible even if cleanup runs before the next snapshot.
function impact(s: GameState, u: GameUnit, delta: number) {
  if (!delta) return;
  const events = (s.impacts ??= []);
  events.push({ id: crypto.randomUUID(), iid: u.iid, name: u.name, delta });
  if (events.length > 24) events.shift();
}
/** Central damage entry point: Prevention pools absorb damage before it sticks. */
function applyDamage(s: GameState, u: GameUnit, n: number, combat = false, source?: string): void {
  if (!combat && n > 0 && source)
    n += 3 * board(s).filter((g) => g.ownerId === source && g.attached && g.code === 'sfd-191-221').length;
  if (!combat && s.fog) return;
  if (!combat && n > 0 && s.battlefields.some((b) => b.code === 'ogn-296-298' && b.units.includes(u))) n++;
  let dmg = n * (u.doubleDamage || 1);
  const prev = u.preventT || 0;
  if (prev > 0 && dmg > 0) {
    const used = Math.min(prev, dmg);
    u.preventT = prev - used;
    dmg -= used;
    if (used > 0) log(s, `${u.name} prevents ${used} damage.`);
  }
  if (dmg > 0) impact(s, u, -dmg);
  if (dmg > 0) u.damage += s.fragile || u.fragile ? Math.max(dmg, effectiveMight(u, true) + 100) : dmg;
}
export function buildGame(
  players: {
    userId: string;
    name: string;
    deckCards: { code: string; name: string; imageUrl?: string; preferred?: boolean }[];
  }[],
  rngFirst?: string,
): GameState {
  const s: GameState = {
    status: 'setup',
    phase: 'awaken',
    turn: 0,
    activePlayer: '',
    firstPlayerId: rngFirst || '',
    winnerId: null,
    battlefields: [],
    players: {},
    log: [],
    chain: [],
    showdown: null,
    awaiting: [],
    spellsPlayed: {},
  };
  const battlefieldPool = shuffle(
    (cardDb as unknown as CardDef[]).filter((c) => c.type === 'Battlefield' && !banned(c)),
  );
  players.forEach((p, idx) => {
    const supplied = p.deckCards.map((u) => cardDef(u.code)).filter((c): c is CardDef => !!c);
    const legends = supplied.filter((c) => c.type === 'Legend');
    const legend = legends.length === 1 ? legends[0] : undefined;
    const deck = p.deckCards
      .filter((u) => !['Rune', 'Legend', 'Battlefield', 'Token'].includes(cardDef(u.code)?.type || ''))
      .map((u) => ({
        iid: crypto.randomUUID(),
        code: u.code,
        name: u.name,
        ...(u.imageUrl ? { imageUrl: u.imageUrl } : {}),
        ownerId: p.userId,
        damage: 0,
        exhausted: false,
        stunned: false,
        buffT: 0,
        shieldT: 0,
        tankT: false,
        assaultT: 0,
        cantMove: false,
      }));
    // Keep supplied runes, filling empty slots for older main-only lists.
    const domains = [
      ...new Set(
        deck
          .map((u) => cardDef(u.code)?.domains?.[0])
          .filter((d): d is string => !!d && BASIC_RUNES.includes(d)),
      ),
    ];
    const domainList = domains.length ? domains : ['Fury'];
    const runeDeck = supplied
      .filter((c) => c.type === 'Rune')
      .slice(0, RUNE_DECK_SIZE)
      .map((c) => ({ code: c.code, name: c.name, domain: c.domains[0] }));
    for (let i = runeDeck.length; i < RUNE_DECK_SIZE; i++) {
      const dom = domainList[i % domainList.length];
      const runeCard = (cardDb as unknown as CardDef[]).find(
        (c) => c.type === 'Rune' && c.domains[0] === dom,
      );
      if (runeCard) runeDeck.push({ code: runeCard.code, name: runeCard.name, domain: dom });
    }
    s.players[p.userId] = {
      userId: p.userId,
      name: p.name,
      preferredChampion: markedChampion(p.deckCards, legend, cardDef),
      legendCode: legend?.code ?? null,
      legendName: legend?.name ?? null,
      legendExhausted: false,
      base: [],
      mainDeck: shuffle(deck),
      hand: [],
      trash: [],
      championZone: [],
      runeDeck: shuffle(runeDeck),
      runesBoard: [],
      score: 0,
      xp: 0,
      ready: false,
      mulliganTaken: false,
      firstTurnDone: false,
    };
    const fields = supplied.filter((c) => c.type === 'Battlefield').slice(0, 3);
    const three = fields.length ? fields : battlefieldPool.slice(idx * 3, idx * 3 + 3);
    const chosen = three[crypto.getRandomValues(new Uint32Array(1))[0] % three.length];
    s.battlefields.push({
      code: chosen.code,
      name: chosen.name,
      ...(chosen.imageUrl ? { imageUrl: chosen.imageUrl } : {}),
      controllerId: null,
      units: [],
    });
    log(
      s,
      `${p.name} brought battlefield: ${chosen.name} (offered: ${three.map((b) => b.name).join(', ')})`,
    );
  });
  return s;
}

export function setLegend(s: GameState, userId: string, code: string): string | null {
  const def = cardDef(code);
  if (!def || def.type !== 'Legend') return 'Pick a Legend card.';
  const p = s.players[userId];
  if (!p) return 'Not in this game.';
  if (s.status !== 'setup' || p.ready || p.championZone.length) return 'Legend selection is closed.';
  if (p.legendCode !== code) delete p.preferredChampion;
  p.legendCode = code;
  p.legendName = def.name;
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
  if (!p.hand.length && !p.mulliganTaken) drawCards(s, userId, OPENING_HAND);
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
  me.runesBoard.forEach((r) => {
    r.exhausted = false;
  });
  me.base.forEach((u) => {
    u.exhausted = false;
  });
  me.legendExhausted = false;
  s.spellsPlayed = {};
  s.fog = false;
  s.fragile = false;
  for (const player of Object.values(s.players)) {
    player.friendlyDied = false;
    player.played = 0;
    player.readyEntry = false;
    player.nextBuff = false;
    player.buffBonus = 0;
  }
  for (const player of Object.values(s.players)) player.fanfare = [];
  for (const bf of s.battlefields)
    for (const u of bf.units) if (u.ownerId === s.activePlayer) u.exhausted = false;
  log(s, `— Turn ${s.turn}: ${me.name}'s Awaken Phase — everything readies.`);
  s.phase = 'beginning';
  for (const g of [...me.base])
    if (g.code === 'sfd-186-221' && !g.attached) killUnit(s, locateUnit(s, g.iid)!);
  refreshBonuses(s);
  // Beginning: score holds (+ Hunt XP), once per battlefield.
  let held = 0;
  s.battlefields.forEach((bf, i) => {
    if (s.winnerId) return;
    if (bf.controllerId === s.activePlayer) {
      bf.controllerId = playerUnitsAt(s, i, s.activePlayer).length > 0 ? s.activePlayer : null; // control requires a unit there
    }
    if (bf.controllerId === s.activePlayer) {
      held++;
      if (bf.code === 'ogn-280-298') drawCards(s, me.userId, 1);
      if (bf.code === 'rad-160-167' && !me.runeDeck.length) {
        me.score++;
        log(s, me.name + ' scores an extra point at ' + bf.name + '.');
      }
      const holding = playerUnitsAt(s, i, me.userId);
      if (bf.code === 'ogn-293-298' && holding.length >= 7) {
        finish(s, me, me.name + ' wins by holding ' + bf.name + ' with seven units.');
        return;
      }
      if (bf.code === 'ogn-275-298') recruits(s, me, 1);
      if (bf.code === 'ogn-283-298')
        chooseUnit(s, me, 'giveBuff', 'Buff a unit here', (x) => bf.units.includes(x));
      for (const u of holding) {
        scoreGear(s, me, u, true);
        if (['ogn-066-298', 'ogn-066a-298'].includes(u.code)) me.score++;
        if (['ven-042-166', 'ven-042a-166', 'ven-170-166'].includes(u.code) && holding.length === 2)
          drawCards(s, me.userId, 1);
        if (u.code === 'sfd-027-221') drawCards(s, me.userId, 2);
        if (u.code === 'sfd-152-221') me.base.push(token(me, 'gold', 'Gold'), token(me, 'gold', 'Gold'));
        if (u.code === 'sfd-035-221')
          offer(
            s,
            me.userId,
            'retrieve',
            'Return a unit or gear to hand',
            [
              ...me.trash
                .filter((x) => ['Gear', 'Unit'].includes(cardDef(x.code)?.type || ''))
                .map(choiceLabel),
              { id: 'skip', label: 'Skip' },
            ],
            me.userId,
          );
      }
      for (const u of [...bf.units])
        if (u.ownerId !== me.userId && (cardDef(u.code)?.kw.deploy || u.code === 'token-bomb')) {
          const loc = locateUnit(s, u.iid);
          if (loc) killUnit(s, loc);
        }
      bf.units
        .filter((u) => u.ownerId === s.activePlayer)
        .forEach((u) => {
          const kw = cardDef(u.code)?.kw;
          if (kw?.hunt) {
            me.xp += kw.hunt;
            log(s, `${u.name} [Hunt ${kw.hunt}] — ${me.name} gains ${kw.hunt} XP.`);
          }
        });
    }
  });
  if (s.winnerId) return;
  if (held) {
    me.score += held;
    log(
      s,
      `${me.name} holds ${held} battlefield${held === 1 ? '' : 's'}: +${held} point${held === 1 ? '' : 's'} (score ${me.score}).`,
    );
    checkWin(s);
    if (s.winnerId) return;
  }
  // Channel: 2 runes — 3 on your first turn if you went second (last player).
  const channelCount = !me.firstTurnDone && s.activePlayer !== s.firstPlayerId ? 3 : 2;
  me.firstTurnDone = true;
  const available = Math.min(me.runeDeck.length, channelCount);
  for (let i = 0; i < available; i++) {
    const r = me.runeDeck.shift() as { code: string; name: string; domain: string };
    me.runesBoard.push({
      iid: crypto.randomUUID(),
      code: r.code,
      name: r.name,
      domain: r.domain,
      exhausted: false,
    });
  }
  log(s, `${me.name} channels ${available} runes.`);
  // Draw phase: draw 1.
  drawCards(s, s.activePlayer, 1);
  s.phase = 'main';
  log(s, `${me.name}'s Main Phase.`);
}

export function endTurn(s: GameState, userId: string): string | null {
  if (s.decisions?.length) return 'Finish the pending decision first.';
  if (s.status !== 'playing' || s.phase !== 'main' || s.activePlayer !== userId) return 'Not your turn.';
  if (s.chain.length > 0)
    return 'The Chain must resolve before the turn can end — everyone passes Priority first.';
  if (s.showdown) return 'The showdown must resolve before the turn can end — pass Focus first.';
  for (const gear of board(s)) {
    if (gear.code !== 'unl-019-219' || !gear.attached) continue;
    const host = locateUnit(s, gear.attached)?.u;
    if (host?.ownerId === userId && host.conqueredTurn !== s.turn) {
      detachGear(s, gear);
      hit(s, host, 4, userId);
    }
  }
  // Ending Phase: every unit on the board heals, rune pools empty, pass turn.
  // (Runes do NOT ready here — they ready in the controller's own Awaken Phase.)
  // Temporary spell effects expire: buffs, granted Shield and Stun end.
  for (const u of board(s)) {
    if (u.returnTo) {
      const loc = locateUnit(s, u.iid)!;
      loc.remove();
      u.ownerId = u.returnTo;
      u.returnTo = undefined;
      s.players[u.ownerId].base.push(u);
      followGear(s, u, null);
      if (loc.fromBf != null) updateControl(s, loc.fromBf);
    }
    if (u.restoreEmpower !== undefined) {
      u.empowered = u.restoreEmpower;
      u.restoreEmpower = undefined;
    }
    u.ganking = false;
  }
  for (const p of Object.values(s.players)) {
    for (const m of p.mines || [])
      for (let i = 0; i < m.n; i++)
        s.battlefields[m.field].units.push({ ...token(p, 'bomb', 'Bomb'), exhausted: false });
    p.mines = [];
  }
  for (const u of board(s))
    if (u.temporary) {
      const loc = locateUnit(s, u.iid);
      if (loc) killUnit(s, loc);
    }
  const clearTemp = (u: GameUnit) => {
    if (u.damage > 0) impact(s, u, u.damage);
    u.damage = 0;
    u.buffT = 0;
    u.shieldT = 0;
    u.stunned = false;
    u.tankT = false;
    u.assaultT = 0;
    u.cantMove = false;
    u.mightSetT = undefined;
    u.preventT = undefined;
    u.rescue = false;
    u.fragile = false;
    u.temporary = false;
    u.doubleDamage = undefined;
    u.bonus = 0;
  };
  for (const bf of s.battlefields) bf.units.forEach(clearTemp);
  Object.values(s.players).forEach((p) => {
    p.base.forEach(clearTemp);
    p.hand.forEach((u) => {
      u.damage = 0;
      u.buffT = 0;
      u.shieldT = 0;
      u.stunned = false;
    });
    p.championZone.forEach(clearTemp);
  });
  resetConquered(s);
  log(s, `${s.players[userId].name}'s Ending Phase — all units heal, pools empty.`);
  s.turn++;
  s.activePlayer = s.extraTurns?.pop() || Object.keys(s.players).find((id) => id !== userId) || userId;
  beginTurn(s);
  return null;
}

function autoPay(s: GameState, p: GamePlayer, def: CardDef, reserved?: GameUnit | null): string | null {
  const plan = planPayment(p, def, board(s), !!s.showdown, cardDef, reserved);
  if ('error' in plan) return plan.detail || plan.error!;
  const { ready, taps, tapLegend, gold, recycle } = plan;
  for (const r of ready) r.exhausted = true;
  for (const u of taps) u.exhausted = true;
  if (tapLegend) p.legendExhausted = true;
  for (const u of gold) locateUnit(s, u.iid)?.remove();
  if (taps.length || tapLegend || gold.length)
    log(
      s,
      p.name +
        ' pays with ' +
        [...taps, ...gold]
          .map((x) => x.name)
          .concat(tapLegend ? ['Legend'] : [])
          .join(', ') +
        '.',
    );
  recycle.forEach((r) => {
    p.runesBoard = p.runesBoard.filter((x) => x.iid !== r.iid);
    p.runeDeck.push({ code: r.code, name: r.name, domain: r.domain }); // recycled rune goes to the bottom of the rune deck
  });
  return null;
}

/** Find a unit anywhere on the board (battlefields or bases) with a remover. */
function locateUnit(
  s: GameState,
  iid: string,
): { u: GameUnit; remove: () => void; fromBf: number | null; ownerId: string } | null {
  for (let i = 0; i < s.battlefields.length; i++) {
    const idx = s.battlefields[i].units.findIndex((x) => x.iid === iid);
    if (idx >= 0) {
      const bf = s.battlefields[i];
      return {
        u: bf.units[idx],
        fromBf: i,
        ownerId: bf.units[idx].ownerId,
        remove: () => {
          bf.units = bf.units.filter((x) => x.iid !== iid);
        },
      };
    }
  }
  for (const p of Object.values(s.players)) {
    const idx = p.base.findIndex((x) => x.iid === iid);
    if (idx >= 0) {
      const base = p.base;
      return {
        u: base[idx],
        fromBf: null,
        ownerId: base[idx].ownerId,
        remove: () => {
          base.splice(
            base.findIndex((x) => x.iid === iid),
            1,
          );
        },
      };
    }
  }
  return null;
}

function killUnit(s: GameState, loc: NonNullable<ReturnType<typeof locateUnit>>): void {
  const owner = s.players[loc.ownerId];
  const group = loc.fromBf === null ? owner.base : s.battlefields[loc.fromBf].units;
  const alone = !group.some((x) => x !== loc.u && isUnit(x) && x.ownerId === loc.ownerId);
  loc.remove();
  if (loc.u.code === 'token-bomb' && loc.fromBf !== null) {
    const field = s.battlefields[loc.fromBf];
    const enemy = field.units.find((u) => u.ownerId !== loc.ownerId && isUnit(u));
    if (enemy) {
      applyDamage(s, enemy, 2, false, loc.ownerId);
      if (enemy.damage >= effectiveMight(enemy, false)) killUnit(s, locateUnit(s, enemy.iid)!);
    }
    for (const bomb of [...field.units])
      if (bomb.code === 'token-bomb' && bomb.ownerId === loc.ownerId) {
        const next = locateUnit(s, bomb.iid);
        if (next) killUnit(s, next);
      }
  }
  const angel = board(s).find((g) => g.attached === loc.u.iid && g.code === 'sfd-051-221');
  if (angel) killUnit(s, locateUnit(s, angel.iid)!);
  if (loc.u.rescue || angel) {
    impact(s, loc.u, loc.u.damage);
    Object.assign(loc.u, { rescue: false, damage: 0, exhausted: true });
    owner.base.push(loc.u);
    followGear(s, loc.u, null);
    refreshBonuses(s);
    if (loc.fromBf !== null) updateControl(s, loc.fromBf);
    log(s, loc.u.name + ' is rescued and recalled.');
    return;
  }
  const shears = copies(loc.u, 'sfd-172-221');
  const drive = board(s).find((g) => g.attached === loc.u.iid && g.code === 'sfd-090-221');
  const departed = leave(s, loc.u, drive ? 'banished' : 'trash');
  if (drive && departed) {
    departed.banishedWith = drive.iid;
    log(s, drive.name + ' banishes ' + loc.u.name + '.');
  }
  if (shears) drawCards(s, owner.userId, shears);
  const firstDeath = isUnit(loc.u) && !owner.friendlyDied;
  if (isUnit(loc.u)) owner.friendlyDied = true;
  if (isUnit(loc.u))
    for (const ally of board(s).filter((x) => x.ownerId === loc.ownerId)) {
      if (ally.code === 'unl-129-219') owner.xp++;
      if (firstDeath && ally.code === 'ogn-118-298') drawCards(s, owner.userId, 1);
    }
  if (firstDeath && loc.u.code === 'ogn-118-298') drawCards(s, owner.userId, 1);
  if (['ogn-216-298', 'unl-152-219'].includes(loc.u.code)) channel(owner, 1);
  if (loc.u.code === 'sfd-155-221') owner.base.push(token(owner, 'gold', 'Gold'));
  if (loc.u.code === 'ogn-239-298') recruits(s, owner, 3);
  if (loc.u.code === 'unl-067-219')
    chooseUnit(s, owner, 'hitFour', 'Deal 4 to an enemy unit', (x) => x.ownerId !== owner.userId);
  if (
    (alone && ['sfd-036-221', 'unl-221-219'].includes(loc.u.code)) ||
    (!alone && loc.u.code === 'unl-156-219')
  )
    drawCards(s, loc.ownerId, 1);
  if (loc.u.code === 'ogn-096-298') drawCards(s, owner.userId, 1);
  if (loc.u.code === 'sfd-167-221' && effectiveMight(loc.u, false) >= 5) drawCards(s, owner.userId, 2);
  if (['unl-172-219', 'unl-172a-219'].includes(loc.u.code))
    drawCards(s, owner.userId, s.phase === 'beginning' && s.activePlayer === owner.userId ? 2 : 1);
  if (loc.u.code === 'ogn-075-298') {
    channel(owner, 2);
    drawCards(s, loc.ownerId, 1);
  }
  log(s, `${loc.u.name} dies.`);

  if (loc.fromBf !== null) updateControl(s, loc.fromBf);
  refreshBonuses(s);
}

type Decision = {
  key: string;
  who: string;
  action: string;
  prompt: string;
  options: { id: string; label: string }[];
  count: number;
  source: string;
  field?: number;
  target?: string;
};
function offer(
  s: GameState,
  who: string,
  action: string,
  prompt: string,
  options: { id: string; label: string }[],
  source: string,
  count = 1,
  field?: number,
  target?: string,
) {
  if (options.length && count > 0)
    (s.decisions ??= []).push({
      key: crypto.randomUUID(),
      who,
      action,
      prompt,
      options,
      source,
      count,
      field,
      target,
    });
}
const choiceLabel = (u: { iid: string; name: string; code: string }) => ({
  id: u.iid,
  label: cardDef(u.code)?.fullName || u.name,
});
function token(p: GamePlayer, code: string, name: string, might?: number): GameUnit {
  return {
    code: 'token-' + code,
    name,
    ownerId: p.userId,
    iid: crypto.randomUUID(),
    damage: 0,
    buffT: 0,
    shieldT: 0,
    tankT: false,
    assaultT: 0,
    cantMove: false,
    exhausted: true,
    stunned: false,
    tokenMight: might,
  };
}
function playRevealed(s: GameState, id: string, u: GameUnit, mode: string) {
  const p = s.players[id],
    d = cardDef(u.code)!;
  const cost = {
    ...d,
    energy: mode.startsWith('dig')
      ? Math.max(0, (d.energy || 0) - 5)
      : mode === 'rush'
        ? Math.max(0, (d.energy || 0) - 2)
        : 0,
    power: mode === 'stealTop' ? 0 : d.power,
  };
  const owner = s.players[u.originalOwner || u.ownerId];
  (owner.banished ??= []).push(u);
  log(s, p.name + ' reveals ' + u.name);
  if (!['Gear', 'Unit'].includes(d.type) || d.kw.deploy || autoPay(s, p, cost)) {
    log(s, u.name + ' remains banished. Additional play choices require manual resolution.');
    return;
  }
  owner.banished = owner.banished.filter((x) => x !== u);
  const fresh = mkUnit(d, id);
  fresh.originalOwner = owner.userId;
  p.base.push(fresh);
  if (isUnit(fresh)) enter(s, p, fresh);
  else gearPlayed(s, p, fresh);
}
export function decide(s: GameState, id: string, key: string, ids: string[]): string | null {
  const q = s.decisions?.[0];
  if (
    !q ||
    q.key !== key ||
    q.who !== id ||
    ids.length !== q.count ||
    new Set(ids).size !== ids.length ||
    ids.some((i) => !q.options.some((o) => o.id === i))
  )
    return 'Choose the requested options for the current decision.';
  const p = s.players[id],
    opp = s.players[otherPlayer(s, id)],
    key0 = ids[0],
    loc = locateUnit(s, q.target || key0);
  const field = q.field === undefined ? undefined : s.battlefields[q.field];
  s.decisions!.shift();
  switch (q.action) {
    case 'hitFour':
    case 'hitOne':
      if (loc) hit(s, loc.u, q.action === 'hitOne' ? 1 : 4, id);
      break;
    case 'plusThree':
    case 'plusOne':
      if (loc) loc.u.buffT += q.action === 'plusOne' ? 1 : 3;
      break;
    case 'stunOne':
      if (loc) loc.u.stunned = true;
      break;
    case 'giveBuff':
      if (loc) loc.u.buff = true;
      break;
    case 'giveGanking':
      if (loc) loc.u.ganking = true;
      break;
    case 'captain':
      if (key0 === 'draw') drawCards(s, id, 1);
      if (key0 === 'buff' && loc) loc.u.buff = true;
      break;
    case 'negotiate':
      drawCards(s, id, 1);
      drawCards(s, key0, 1);
      break;
    case 'retrieve': {
      const u = p.trash.find((x) => x.iid === key0);
      if (u) {
        p.trash = p.trash.filter((x) => x !== u);
        leave(s, u, 'hand');
      }
      break;
    }
    case 'plusEight':
      if (loc) loc.u.buffT += 8;
      break;
    case 'readyOne':
      if (loc) loc.u.exhausted = false;
      break;
    case 'loot':
    case 'lunar': {
      const u = p.hand.find((x) => x.iid === key0);
      if (u) {
        p.hand = p.hand.filter((x) => x !== u);
        p.trash.push(u);
        drawCards(s, id, q.action === 'loot' ? 1 : 2);
      }
      break;
    }
    case 'bargain':
      if (key0 === 'draw') drawCards(s, q.source, 2);
      else if (loc) {
        applyDamage(s, loc.u, 6, false, id);
        if (loc.u.damage >= effectiveMight(loc.u, false)) killUnit(s, loc);
      }
      break;
    case 'deck':
      if (loc) {
        loc.remove();
        unlink(s, loc.u);
        const owner = s.players[loc.u.originalOwner || loc.ownerId];
        const u = mkUnit(cardDef(loc.u.code)!, owner.userId);
        if (key0 === 'top') owner.mainDeck.unshift(u);
        else owner.mainDeck.push(u);
        if (loc.fromBf != null) updateControl(s, loc.fromBf);
      }
      break;
    case 'sac':
      if (loc) killUnit(s, loc);
      break;
    case 'survive':
      (s.savedUnits ??= []).push(key0);
      if (!s.decisions?.some((x) => x.action === 'survive')) {
        for (const u of board(s).filter(isUnit))
          if (!s.savedUnits.includes(u.iid)) killUnit(s, locateUnit(s, u.iid)!);
        s.savedUnits = [];
      }
      break;
    case 'recycle':
    case 'force': {
      const u = opp.hand.find((x) => x.iid === key0);
      if (!u) break;
      opp.hand = opp.hand.filter((x) => x !== u);
      if (q.action === 'force' && field) {
        field.units.push(u);
        enter(s, opp, u);
        u.stunned = true;
        if (!s.showdown) openShowdown(s, q.field!, opp.userId);
      } else opp.mainDeck.push(u);
      break;
    }
    case 'reduce': {
      for (const o of q.options)
        if (!ids.includes(o.id)) {
          const r = p.runesBoard.find((x) => x.iid === o.id);
          if (r) {
            p.runesBoard = p.runesBoard.filter((x) => x !== r);
            p.runeDeck.push({ name: r.name, domain: r.domain, code: r.code });
            continue;
          }
          const hand = p.hand.find((x) => x.iid === o.id);
          if (hand) {
            p.hand = p.hand.filter((x) => x !== hand);
            p.mainDeck.push(hand);
            continue;
          }
          const place = locateUnit(s, o.id);
          if (!place) continue;
          place.remove();
          unlink(s, place.u);
          if (place.fromBf !== null) updateControl(s, place.fromBf);
          if (!place.u.code.startsWith('token-')) {
            const owner = s.players[place.u.originalOwner || id];
            owner.mainDeck.push(mkUnit(cardDef(place.u.code)!, owner.userId));
          }
        }
      break;
    }
    case 'dig':
    case 'digGear':
    case 'rush':
    case 'future': {
      const top = p.mainDeck.splice(0, q.action === 'rush' ? 2 : 5);
      const chosen = top.find((u) => u.iid === key0),
        rest = top.filter((u) => u !== chosen);
      if (q.action === 'rush') p.hand.push(...rest);
      else p.mainDeck.push(...shuffle(rest));
      if (chosen) playRevealed(s, id, chosen, q.action);
      break;
    }
    case 'bomb':
      s.battlefields[Number(key0)].units.push({ ...token(p, 'bomb', 'Bomb'), exhausted: false });
      break;
    case 'bow':
    case 'riven':
      if (loc)
        hit(s, loc.u, q.action === 'bow' ? 2 : 2 * (locateUnit(s, q.source)?.u.equipment?.length || 0), id);
      break;
    case 'ring': {
      const card = p.hand.find((c) => c.iid === key0);
      if (card) {
        p.hand = p.hand.filter((c) => c !== card);
        p.trash.push(card);
      }
      drawCards(s, id, 1);
      break;
    }
    case 'rites': {
      const card = p.trash.find((c) => c.iid === key0);
      if (card && !autoPay(s, p, cardDef(card.code)!)) {
        p.trash = p.trash.filter((c) => c !== card);
        p.base.push(card);
        p.played = (p.played || 0) + 1;
        enter(s, p, card);
      }
      break;
    }
    case 'weapon':
      if (loc && key0 !== 'skip') {
        const gear = locateUnit(s, key0)?.u;
        if (gear) queueAttachment(s, gear, loc.u, 'Weaponmaster');
      }
      break;
    case 'recycleCost': {
      const gear = locateUnit(s, q.source)?.u;
      if (gear && loc && key0 === 'pay')
        offer(
          s,
          id,
          'weaponCost',
          'Last Rites · Recycle two cards',
          p.trash.map(choiceLabel),
          gear.iid,
          2,
          undefined,
          loc.u.iid,
        );
      break;
    }
    case 'weaponCost': {
      const gear = locateUnit(s, q.source)?.u;
      if (gear && loc && key0 !== 'skip') {
        const payment = key0 === 'pay' ? [] : ids;
        const err = payEquip(s, p, gear, loc.u, payment, true);
        if (!err) transfer(s, gear, loc.u);
        else log(s, err);
      }
      break;
    }
    case 'jax':
      if (key0 === 'draw' && !autoPay(s, p, { ...cardDef('sfd-119-221')!, energy: 1, power: 0 }))
        drawCards(s, id, 1);
      break;
    case 'attach':
      if (loc && q.target) {
        const gear = locateUnit(s, q.target);
        const host = locateUnit(s, key0);
        if (gear && host) queueAttachment(s, gear.u, host.u, 'Quick-Draw');
      }
      break;
  }
  refreshBonuses(s);
  if (!s.decisions?.length && s.pendingPass) {
    const who = s.pendingPass;
    s.pendingPass = undefined;
    afterSpell(s, who);
  }
  return null;
}
function afterSpell(s: GameState, userId: string) {
  if (s.chain.length) {
    const next = otherPlayer(s, userId);
    s.awaiting = [next, userId];
  } else if (s.showdown) {
    s.showdown.passed = 0;
    s.showdown.focusId = otherPlayer(s, s.showdown.focusId);
  }
  checkWin(s);
}
// Attached gear remains an individually targetable board piece. Keep its location
// synchronized without spending a move or firing a second movement trigger.
function placeGear(s: GameState, gear: GameUnit, host?: GameUnit, field: number | null = null) {
  const loc = locateUnit(s, gear.iid);
  if (!loc) return;
  const dest = field === null ? s.players[host?.ownerId ?? gear.ownerId].base : s.battlefields[field].units;
  if (!dest.includes(gear)) {
    loc.remove();
    dest.push(gear);
  }
}

function followGear(s: GameState, unit: GameUnit, field: number | null) {
  for (const gear of board(s)) if (gear.attached === unit.iid) placeGear(s, gear, unit, field);
}

function queueAttachment(
  s: GameState,
  gear: GameUnit,
  unit: GameUnit,
  trigger: NonNullable<ChainItem['trigger']>,
) {
  const id = unit.ownerId;
  s.chain.push({
    id: crypto.randomUUID(),
    code: gear.code,
    name: trigger + ' · ' + gear.name + ' → ' + unit.name,
    ownerId: id,
    fx: [],
    equipIid: gear.iid,
    targetIid: unit.iid,
    trigger,
  });
  s.awaiting = [id, otherPlayer(s, id)];
  if (s.showdown) s.showdown.passed = 0;
}
function weaponOptions(s: GameState, p: GamePlayer, gear: GameUnit, unit: GameUnit) {
  const def = cardDef(gear.code);
  const price = equipPrice(def, effectiveMight(unit, false), false, true);
  if (!def || !price) return;
  const { energy, power, domains, extra } = price;
  if ('error' in planPayment(p, { ...def, energy, power, domains }, board(s), !!s.showdown, cardDef))
    return;
  if (extra === 'xp' && !p.xp) return;
  if (extra === 'recycle' && p.trash.length < 2) return;
  const sacrifices = board(s).filter((x) => x.ownerId === p.userId && isUnit(x) && x !== unit);
  if (extra === 'kill' && !sacrifices.length) return;
  return { price, sacrifices };
}
const skip = { id: 'skip', label: 'Skip' };
function weaponmaster(s: GameState, p: GamePlayer, unit: GameUnit) {
  const options = [];
  for (const gear of board(s)) {
    if (gear.ownerId !== p.userId || !isEquipment(gear) || gear.attached === unit.iid) continue;
    const opt = weaponOptions(s, p, gear, unit);
    if (!opt) continue;
    const from = gear.attached ? locateUnit(s, gear.attached)?.u : undefined;
    const where = s.battlefields.find((b) => b.units.includes(gear))?.name || 'Base';
    options.push({
      id: gear.iid,
      label: gear.name + (from ? ' from ' + from.name : '') + ' · ' + where + ' · ' + opt.price.label,
    });
  }
  if (options.length)
    offer(
      s,
      p.userId,
      'weapon',
      'Weaponmaster · Equip ' + unit.name + '?',
      [...options, skip],
      p.userId,
      1,
      undefined,
      unit.iid,
    );
}
function resolveWeapon(s: GameState, p: GamePlayer, gear: GameUnit, unit: GameUnit) {
  const opt = weaponOptions(s, p, gear, unit);
  if (!opt) {
    log(s, 'Weaponmaster payment unavailable. Equipment stays in place.');
    return;
  }
  const { price, sacrifices } = opt;
  const recycle = price.extra === 'recycle';
  const options =
    price.extra === 'kill' ? sacrifices.map(choiceLabel) : [{ id: 'pay', label: price.label }];
  options.push(skip);
  offer(
    s,
    p.userId,
    recycle ? 'recycleCost' : 'weaponCost',
    'Weaponmaster · ' + gear.name + ' · ' + price.label,
    options,
    gear.iid,
    1,
    undefined,
    unit.iid,
  );
}
function transfer(s: GameState, gear: GameUnit, unit: GameUnit) {
  if (gear.attached) detachGear(s, gear);
  if (locateUnit(s, gear.iid)) attachGear(s, gear, unit);
}
function scoreGear(s: GameState, p: GamePlayer, u: GameUnit, hold: boolean) {
  p.xp += copies(u, 'unl-096-219');
  const both = copies(u, 'sfd-030-221');
  if (hold || both) {
    p.score += copies(u, 'sfd-115-221');
    for (let n = 2 * copies(u, 'sfd-086-221'); n > 0; n--)
      p.base.push({ ...token(p, 'gold', 'Gold'), exhausted: true });
  }
  if (!hold || both) {
    channel(p, copies(u, 'sfd-118-221'));
    if (copies(u, 'sfd-108-221')) u.buff = true;
    for (let i = copies(u, 'sfd-134-221'); i > 0; i--)
      p.base.push({ ...token(p, 'gold', 'Gold'), exhausted: true });
    for (let i = copies(u, 'sfd-124-221'); i > 0; i--) {
      if (!p.hand.length) drawCards(s, p.userId, 1);
      else
        offer(
          s,
          p.userId,
          'ring',
          "Doran's Ring · Discard 1, then draw 1",
          p.hand.map(choiceLabel),
          p.userId,
        );
    }
  }
  for (let i = copies(u, 'sfd-150-221'); i > 0; i--) {
    const units = p.trash.filter(
      (c) => isUnit(c) && !('error' in planPayment(p, cardDef(c.code)!, board(s), !!s.showdown, cardDef)),
    );
    if (units.length)
      offer(
        s,
        p.userId,
        'rites',
        'Last Rites · Play a unit at base for its cost?',
        [...units.map(choiceLabel), skip],
        p.userId,
      );
  }
}
function refreshBonuses(s: GameState) {
  for (const u of board(s)) if (u.equipment?.length) refreshGear(s, u);
}
function refreshGear(s: GameState, unit: GameUnit) {
  const items = board(s).filter((g) => g.attached === unit.iid);
  unit.equipment = items.map((g) => g.code);
  const pair = s.battlefields.some(
    (b) =>
      b.units.includes(unit) && b.units.filter((x) => x.ownerId === unit.ownerId && isUnit(x)).length === 2,
  );
  unit.equipmentMight = items.reduce(
    (n, g) =>
      n +
      (cardDef(g.code)?.might || 0) +
      additionalMight(g.code, g.attachedTurn === s.turn, s.players[unit.ownerId].xp, pair),
    0,
  );
}
function attachGear(s: GameState, gear: GameUnit, unit: GameUnit) {
  const host = locateUnit(s, unit.iid);
  if (!host || !isUnit(unit) || gear.ownerId !== unit.ownerId || gear.attached) return;
  gear.attached = unit.iid;
  placeGear(s, gear, unit, host.fromBf);
  gear.attachedTurn = s.turn;
  refreshGear(s, unit);
  const p = s.players[unit.ownerId];
  if (
    unit.code === 'sfd-119-221' &&
    !(
      'error' in
      planPayment(p, { ...cardDef(unit.code)!, energy: 1, power: 0 }, board(s), !!s.showdown, cardDef)
    )
  )
    offer(
      s,
      p.userId,
      'jax',
      'Jax · Pay 1 Energy to draw a card?',
      [{ id: 'draw', label: 'Pay 1 and draw' }, skip],
      p.userId,
    );
  log(s, gear.name + ' attaches to ' + unit.name + ' (' + effectiveMight(unit, false) + ' Might).');
}

function detachGear(s: GameState, gear: GameUnit) {
  if (!gear.attached) return;
  const loc = locateUnit(s, gear.attached);
  delete gear.attached;
  delete gear.attachedTurn;
  placeGear(s, gear);
  log(s, gear.name + ' detaches.');
  if (loc) {
    const u = loc.u;
    refreshGear(s, u);
    if (u.damage > 0 && u.damage >= effectiveMight(u, false)) killUnit(s, loc);
  }
}

// Called after removal, so gear leaving play isn't recalled with surviving gear.
function unlink(s: GameState, piece: GameUnit) {
  if (piece.attached) detachGear(s, piece);
  for (const gear of board(s)) if (gear.attached === piece.iid) detachGear(s, gear);
  delete piece.equipmentMight;
  delete piece.equipment;
}

export function activateDrive(s: GameState, id: string, iid: string): string | null {
  const p = s.players[id];
  if (
    !p ||
    s.status !== 'playing' ||
    s.phase !== 'main' ||
    s.activePlayer !== id ||
    s.decisions?.length ||
    s.chain.length ||
    s.showdown
  )
    return 'Activate during your open Main Phase.';
  const loc = locateUnit(s, iid);
  if (!loc || loc.ownerId !== id || loc.u.code !== 'sfd-090-221' || loc.u.attached)
    return 'Choose your unattached Zero Drive.';
  const gear = loc.u;
  const err = autoPay(s, p, { ...cardDef(gear.code)!, energy: 3, power: 1 });
  if (err) return err;
  loc.remove();
  leave(s, gear, 'banished');
  s.chain.push({
    id: crypto.randomUUID(),
    code: gear.code,
    ownerId: id,
    name: 'The Zero Drive · Replay banished units',
    trigger: 'Zero Drive',
    fx: [],
    equipIid: iid,
  });
  s.awaiting = [id, otherPlayer(s, id)];
  log(s, p.name + ' banishes The Zero Drive to replay its units.');
  return null;
}
function replayDrive(s: GameState, p: GamePlayer, iid: string) {
  for (const owner of Object.values(s.players)) {
    for (const card of [...(owner.banished || [])]) {
      if (card.banishedWith !== iid || !isUnit(card)) continue;
      owner.banished = owner.banished!.filter((c) => c !== card);
      const u = mkUnit(cardDef(card.code)!, p.userId);
      u.originalOwner = owner.userId;
      p.base.push(u);
      p.played = (p.played || 0) + 1;
      log(s, p.name + ' replays ' + u.name + ' at base.');
      enter(s, p, u);
    }
  }
}

export function equip(
  s: GameState,
  id: string,
  iid: string,
  target: string,
  payment: string[] = [],
): string | null {
  const p = s.players[id];
  if (
    !p ||
    s.status !== 'playing' ||
    s.phase !== 'main' ||
    s.activePlayer !== id ||
    s.decisions?.length ||
    s.chain.length ||
    s.showdown
  )
    return 'Equip during your open Main Phase.';
  const gear = locateUnit(s, iid)?.u,
    unit = locateUnit(s, target)?.u;
  if (!gear || gear.ownerId !== id || gear.attached) return 'Choose your unattached Equipment.';
  if (!unit || unit.ownerId !== id || !isUnit(unit)) return 'Choose a unit you control.';
  const err = payEquip(s, p, gear, unit, payment, false);
  if (err) return err;
  s.chain.push({
    id: crypto.randomUUID(),
    code: gear.code,
    name: 'Equip ' + gear.name + ' → ' + unit.name,
    ownerId: id,
    fx: [],
    equipIid: iid,
    targetIid: target,
  });
  s.awaiting = [id, otherPlayer(s, id)];
  return null;
}
function payEquip(
  s: GameState,
  p: GamePlayer,
  gear: GameUnit,
  unit: GameUnit,
  payment: string[],
  weapon: boolean,
) {
  const id = p.userId;
  const def = cardDef(gear.code);
  const price = equipPrice(def, effectiveMight(unit, false), payment.length > 0, weapon);
  if (!def || !price) return 'This Gear has no Equip ability.';
  const { energy, power, domains, extra } = price;
  const count = extra === 'recycle' ? 2 : extra === 'kill' || extra === 'exhaust' ? 1 : 0;
  if (payment.length !== count || new Set(payment).size !== count) return 'Check the Equip payment.';
  const payer = count === 1 ? locateUnit(s, payment[0]) : null;
  if (count === 1 && (!payer || !isUnit(payer.u) || payer.u.ownerId !== id))
    return 'Choose a friendly unit to pay.';
  if (extra === 'kill' && payer?.u === unit) return 'Choose another unit to sacrifice.';
  if (extra === 'exhaust' && payer?.u.exhausted) return 'Choose a ready unit to exhaust.';
  if (extra === 'xp' && p.xp < 1) return 'Need 1 XP.';
  if (extra === 'recycle' && payment.some((key) => !p.trash.some((c) => c.iid === key)))
    return 'Choose two cards in your trash.';
  const error = autoPay(s, p, { ...def, energy, power, domains }, payer?.u);
  if (error) return error;
  if (extra === 'xp') p.xp--;
  if (extra === 'exhaust') payer!.u.exhausted = true;
  if (extra === 'kill') killUnit(s, payer!);
  if (extra === 'recycle') {
    const recycled = p.trash.filter((c) => payment.includes(c.iid));
    p.trash = p.trash.filter((c) => !payment.includes(c.iid));
    p.mainDeck.push(...shuffle(recycled));
  }
  log(s, p.name + ' equips ' + unit.name + ' with ' + gear.name + ' · ' + price.label + '.');
  return null;
}

function isEquipment(u: GameUnit) {
  return cardDef(u.code)?.type === 'Gear' && /\bEquip\b/.test(cardDef(u.code)?.ability || '');
}
function isUnit(u: GameUnit) {
  return isFighter(u, cardDef);
}
function board(s: GameState) {
  return [...s.battlefields.flatMap((b) => b.units), ...Object.values(s.players).flatMap((p) => p.base)];
}
function channel(p: GamePlayer, n: number) {
  for (const rune of p.runeDeck.splice(0, n))
    p.runesBoard.push({ ...rune, iid: crypto.randomUUID(), exhausted: true });
}
function hit(s: GameState, u: GameUnit, n: number, source?: string) {
  const loc = locateUnit(s, u.iid);
  if (!loc) return;
  applyDamage(s, u, n, false, source);
  if (u.damage > 0 && u.damage >= effectiveMight(u, false)) killUnit(s, loc);
}
function chooseUnit(
  s: GameState,
  p: GamePlayer,
  action: string,
  prompt: string,
  filter: (u: GameUnit) => boolean = () => true,
) {
  offer(
    s,
    p.userId,
    action,
    prompt,
    board(s)
      .filter((x) => isUnit(x) && filter(x))
      .map(choiceLabel),
    p.userId,
  );
}
function recruits(s: GameState, p: GamePlayer, count: number, dest = p.base) {
  for (let i = 0; i < count; i++) {
    const unit = token(p, 'recruit', 'Recruit', 1);
    dest.push(unit);
    enter(s, p, unit);
  }
}
function enter(s: GameState, p: GamePlayer, u: GameUnit) {
  if (
    cardDef(u.code)?.ability?.includes('[Weaponmaster]') ||
    (u.code === 'token-soldier' && ['sfd-197-221', 'sfd-247-221'].includes(p.legendCode || ''))
  )
    weaponmaster(s, p, u);
  u.exhausted = !p.readyEntry && !cardDef(u.code)?.ability?.startsWith('I enter ready.');
  refreshBonuses(s);
  if (p.nextBuff) {
    u.buff = true;
    p.nextBuff = false;
  }
  if (p.fanfare?.length) {
    drawCards(s, p.userId, p.fanfare.length);
    p.fanfare = p.fanfare.map((n) => n - 1).filter(Boolean);
  }
  const team = board(s).filter((x) => x.ownerId === p.userId && isUnit(x));
  const field = s.battlefields.find((b) => b.units.includes(u));
  if (field?.controllerId === p.userId && ['rad-149-167', 'rad-173-167'].includes(p.legendCode || ''))
    u.exhausted = false;
  if (u.code.startsWith('token-') && team.some((x) => ['sfd-171-221', 'sfd-171a-221'].includes(x.code)))
    u.exhausted = false;
  for (const x of team)
    if (x !== u) {
      if (x.code === 'ven-121-166') x.buffT += 2;
      if (x.code === 'ogn-139-298') x.buff = true;
    }
  if (['unl-183-219', 'unl-227-219', 'unl-227-star-219'].includes(p.legendCode || ''))
    chooseUnit(s, p, 'plusOne', 'Give a unit +1 Might this turn');
  switch (u.code) {
    case 'ogs-009-024':
      u.exhausted = false;
      break;
    case 'unl-008-219':
      if (Object.values(s.players).some((x) => x.friendlyDied)) u.exhausted = false;
      break;
    case 'unl-151-219':
      if (p.xp >= 3) u.exhausted = false;
      break;
    case 'unl-034-219':
      p.xp += 2;
      break;
    case 'ogn-137-298':
      channel(p, 1);
      break;
    case 'ogn-217-298':
      if ((p.played || 0) > 1) u.buff = true;
      break;
    case 'ven-026-166':
      chooseUnit(s, p, 'plusThree', 'Give a unit +3 Might this turn');
      break;
    case 'ogn-051-298':
      chooseUnit(s, p, 'stunOne', 'Stun a unit');
      break;
    case 'sfd-007-221':
      chooseUnit(s, p, 'giveGanking', 'Give a unit Ganking this turn');
      break;
    case 'ogn-132-298':
      chooseUnit(s, p, 'readyOne', 'Ready another unit', (x) => x !== u);
      break;
    case 'ogn-136-298':
      chooseUnit(s, p, 'giveBuff', 'Buff another friendly unit', (x) => x !== u && x.ownerId === p.userId);
      break;
    case 'ogn-234-298':
      chooseUnit(s, p, 'sac', 'Kill an enemy unit', (x) => x.ownerId !== p.userId);
      break;
    case 'ogn-165-298':
    case 'ogs-010-024': {
      const type = u.code === 'ogn-165-298' ? 'Unit' : 'Spell';
      offer(
        s,
        p.userId,
        'retrieve',
        'Return a ' + type + ' from trash',
        p.trash.filter((x) => cardDef(x.code)?.type === type).map(choiceLabel),
        p.userId,
      );
      break;
    }
    case 'ogs-018-024':
      for (const x of s.battlefields.flatMap((b) => b.units).filter(isUnit)) hit(s, x, 3, p.userId);
      break;
    case 'rad-001-167':
    case 'rad-023a-167':
      offer(
        s,
        p.userId,
        'bomb',
        'Place a Bomb',
        s.battlefields.map((b, i) => ({ id: String(i), label: b.name })),
        p.userId,
      );
      break;
    case 'rad-009-167':
    case 'rad-049-167': {
      const ready = u.code === 'rad-009-167';
      if (ready) u.exhausted = false;
      const dest = s.battlefields.find((b) => b.units.includes(u))?.units || p.base;
      dest.push({ ...token(p, 'mech', 'Mech', 3), exhausted: !ready && !p.readyEntry });
      break;
    }
    case 'unl-123-219':
      offer(s, p.userId, 'loot', 'Discard one to draw one', p.hand.map(choiceLabel), p.userId);
      break;
    case 'sfd-157-221':
    case 'ogn-211-298': {
      const soldier = u.code === 'sfd-157-221';
      const piece = soldier ? token(p, 'soldier', 'Sand Soldier', 2) : token(p, 'recruit', 'Recruit', 1);
      const dest = s.battlefields.find((b) => b.units.includes(u))?.units || p.base;
      dest.push(piece);
      enter(s, p, piece);
      break;
    }
    case 'sfd-174-221':
      for (let n = 0; n < 4; n++) p.base.push(token(p, 'gold', 'Gold'));
      break;
    case 'sfd-158-221':
      offer(
        s,
        p.userId,
        'sac',
        'Kill an enemy unit with 3 Might or less',
        board(s)
          .filter((x) => isUnit(x) && x.ownerId !== p.userId && effectiveMight(x, false) <= 3)
          .map(choiceLabel),
        p.userId,
      );
      break;
    case 'ogn-082-298':
      offer(
        s,
        p.userId,
        'plusEight',
        'Give a unit +8 Might',
        board(s).filter(isUnit).map(choiceLabel),
        p.userId,
      );
      break;
    case 'sfd-091-221':
      offer(
        s,
        p.userId,
        'captain',
        'Choose an entry effect',
        [
          { id: 'draw', label: 'Draw one card' },
          { id: 'buff', label: 'Buff this unit' },
          { id: 'skip', label: 'Skip' },
        ],
        p.userId,
        1,
        undefined,
        u.iid,
      );
      break;
    case 'rad-099-167': {
      const others = Object.values(s.players).filter((x) => x !== p);
      if (others.length === 1) {
        drawCards(s, p.userId, 1);
        drawCards(s, others[0].userId, 1);
      } else if (others.length)
        offer(
          s,
          p.userId,
          'negotiate',
          'Choose an opponent',
          others.map((x) => ({ id: x.userId, label: x.name })),
          p.userId,
        );
      break;
    }
    case 'ogn-038-298':
      drawCards(s, p.userId, team.filter((x) => effectiveMight(x, false) >= 5).length);
      break;
    case 'sfd-027-221':
      if (p.hand.length <= 2) u.exhausted = false;
      break;
    case 'unl-040-219':
      if (p.xp >= 6) drawCards(s, p.userId, 1);
      break;
    case 'ogn-087-298':
    case 'ven-048-166':
      drawCards(s, p.userId, 1);
      break;
    case 'unl-092-219':
      p.xp++;
      break;
    case 'unl-097-219':
      if (team.reduce((n, x) => n + (x === u ? 0 : effectiveMight(x, false)), 0) >= 5)
        drawCards(s, p.userId, 1);
      break;
    case 'unl-157-219':
      p.xp += team.length;
      break;
  }
}
function leave(s: GameState, u: GameUnit, zone: 'trash' | 'banished' | 'hand') {
  unlink(s, u);
  if (u.code.startsWith('token-')) return;
  const owner = s.players[u.originalOwner || u.ownerId];
  const d = cardDef(u.code);
  if (!d) return;
  const fresh = mkUnit(d, owner.userId);
  if (zone === 'banished') (owner.banished ??= []).push(fresh);
  else owner[zone].push(fresh);
  return fresh;
}
function resolveAdvanced(s: GameState, item: ChainItem) {
  const { code, ownerId: id, selected: ids = [], bfIdx } = item;
  const rule = rules[code],
    p = s.players[id],
    effect = rule.effect;
  const field = bfIdx == null ? undefined : s.battlefields[bfIdx];
  const options = choices(s, id, code, item.id, cardDef);
  const picks = ids.map((key, i) =>
    options[i]?.some((x) => x.id === key) ? locateUnit(s, key)?.u : undefined,
  );
  const [a, b] = picks;
  const targets = picks.filter((x): x is GameUnit => !!x);
  const team = board(s).filter((u) => isUnit(u) && u.ownerId === id);
  const might = (u: GameUnit) => effectiveMight(u, false);
  const hit = (units: GameUnit[], amounts: number[]) => {
    const dead = units.filter((u, i) => {
      applyDamage(s, u, amounts[i], false, id);
      return u.damage > 0 && u.damage >= might(u);
    });
    for (const u of dead) {
      const loc = locateUnit(s, u.iid);
      if (loc) killUnit(s, loc);
    }
  };
  const relocate = (u: GameUnit, zone: 'hand' | 'base' | 'field') => {
    const loc = locateUnit(s, u.iid);
    if (!loc) return;
    if (zone !== 'hand' && (u.attached || (u.ownerId !== id && copies(u, 'ven-073-166')))) return;
    if (zone === 'base' && loc.fromBf !== null && blocksHome(s, u, loc.fromBf)) return;
    loc.remove();
    if (zone !== 'hand') moved(s, u, loc.fromBf, zone === 'base' ? null : (bfIdx ?? null));
    if (zone === 'hand') leave(s, u, 'hand');
    if (zone === 'base') s.players[u.ownerId].base.push(u);
    if (zone === 'field' && field && bfIdx != null) {
      field.units.push(u);
      if (field.units.some((x) => isUnit(x) && x.ownerId !== id)) {
        if (!s.showdown) openShowdown(s, bfIdx, id);
      } else if (field.controllerId !== id) takeControl(s, id, bfIdx);
    }
    if (loc.fromBf !== null) updateControl(s, loc.fromBf);
  };
  if (
    rule.same &&
    targets.length > 1 &&
    new Set(targets.map((x) => locateUnit(s, x.iid)?.fromBf ?? x.ownerId)).size > 1
  )
    return;
  switch (effect) {
    case 'dig':
    case 'digGear': {
      const picks = p.mainDeck
        .slice(0, 5)
        .filter((u) => isUnit(u) || (effect === 'digGear' && cardDef(u.code)?.type === 'Gear'))
        .map(choiceLabel);
      offer(
        s,
        id,
        effect,
        'Choose one to banish and play',
        [...picks, { id: 'skip', label: 'Recycle all' }],
        id,
      );
      break;
    }
    case 'smash':
      if (a) {
        if (isUnit(a)) hit([a], [4]);
        else {
          const controller = s.players[a.ownerId];
          killUnit(s, locateUnit(s, a.iid)!);
          if (code === 'sfd-005-221') drawCards(s, controller.userId, 2);
          if (code === 'rad-101-167') controller.base.push(token(controller, 'gold', 'Gold'));
        }
      }
      break;
    case 'burnBanish':
      if (a) {
        const loc = locateUnit(s, a.iid)!;
        loc.remove();
        leave(s, a, 'banished');
        if (loc.fromBf !== null) updateControl(s, loc.fromBf);
        p.trash.push(...p.mainDeck.splice(0, 2));
      }
      break;
    case 'clone': {
      p.trash.push(...p.mainDeck.splice(0, 3));
      const clone = token(p, 'clone', 'Shadow Clone', 0);
      p.base.push(clone);
      enter(s, p, clone);
      break;
    }
    case 'blinkMany':
    case 'blinkBase':
    case 'blinkHere':
    case 'blinkShot':
    case 'blinkField': {
      for (const u of effect === 'blinkMany' ? targets : a ? [a] : []) {
        const loc = locateUnit(s, u.iid)!;
        loc.remove();
        unlink(s, loc.u);
        if (loc.fromBf != null) updateControl(s, loc.fromBf);
        const d = cardDef(u.code);
        if (!d) continue;
        const owner = s.players[u.originalOwner || u.ownerId],
          fresh = mkUnit(d, owner.userId);
        const idx =
          effect === 'blinkHere' || effect === 'blinkMany'
            ? loc.fromBf
            : effect === 'blinkField'
              ? bfIdx
              : null;
        if (idx != null) {
          const bf = s.battlefields[idx];
          bf.units.push(fresh);
          if (bf.units.some((x) => isUnit(x) && x.ownerId !== owner.userId)) {
            if (!s.showdown) openShowdown(s, idx, owner.userId);
          } else bf.controllerId = owner.userId;
        } else owner.base.push(fresh);
        enter(s, owner, fresh);
      }
      if (effect === 'blinkShot' && b) hit([b], [3]);
      break;
    }
    case 'sacUnit':
    case 'sacGear':
    case 'sacEnemy':
    case 'survive':
    case 'reduce': {
      for (const player of Object.values(s.players)) {
        const who = player.userId;
        if (effect === 'sacEnemy' && who === id) continue;
        const mine = board(s).filter((u) => u.ownerId === who),
          units = mine.filter(isUnit),
          gear = mine.filter((x) => !isUnit(x));
        if (effect === 'reduce') {
          for (const [name, arr] of [
            ['units', units],
            ['gear', gear],
            ['runes', player.runesBoard],
            ['cards in hand', player.hand],
          ] as const)
            if (arr.length > 2) offer(s, who, 'reduce', 'Keep two ' + name, arr.map(choiceLabel), id, 2);
        } else if (effect === 'survive')
          offer(s, who, 'survive', 'Choose a unit to keep', units.map(choiceLabel), id);
        else
          offer(
            s,
            who,
            'sac',
            'Choose one to kill',
            (effect === 'sacGear' ? gear : units).map(choiceLabel),
            id,
          );
      }
      break;
    }
    case 'bargain':
      if (a)
        offer(
          s,
          a.ownerId,
          'bargain',
          'Choose the outcome',
          [
            { id: 'hit', label: 'Take 6 damage on ' + a.name },
            { id: 'draw', label: p.name + ' draws two cards' },
          ],
          id,
          1,
          undefined,
          a.iid,
        );
      break;
    case 'deck':
      if (a)
        offer(
          s,
          a.originalOwner || a.ownerId,
          'deck',
          'Put ' + a.name + ' on your deck',
          [
            { id: 'top', label: 'Top' },
            { id: 'bottom', label: 'Bottom' },
          ],
          id,
          1,
          undefined,
          a.iid,
        );
      break;
    case 'mind':
    case 'force':
    case 'nonunit': {
      const hand = s.players[otherPlayer(s, id)].hand;
      const opts = hand
        .filter((x) => {
          const d = cardDef(x.code)!;
          return effect === 'mind'
            ? d.domains.includes('Mind')
            : effect === 'force'
              ? d.type === 'Unit'
              : d.type !== 'Unit';
        })
        .map(choiceLabel);
      log(s, 'Revealed hand: ' + hand.map((x) => x.name).join(', '));
      if (effect === 'force') opts.push({ id: 'skip', label: 'Skip' });
      offer(
        s,
        id,
        effect === 'force' ? 'force' : 'recycle',
        effect === 'force' ? 'Choose a unit to play' : 'Choose a card to recycle',
        opts,
        id,
        1,
        bfIdx ?? undefined,
      );
      break;
    }
    case 'rush':
      log(
        s,
        'Revealed: ' +
          p.mainDeck
            .slice(0, 2)
            .map((x) => x.name)
            .join(', '),
      );
      offer(
        s,
        id,
        'rush',
        'Choose one to banish and play',
        [...p.mainDeck.slice(0, 2).map(choiceLabel), { id: 'skip', label: 'Draw all' }],
        id,
      );
      break;
    case 'future':
      for (const who of [otherPlayer(s, id), id])
        offer(
          s,
          who,
          'future',
          'Banish one and recycle the rest',
          s.players[who].mainDeck.slice(0, 5).map(choiceLabel),
          id,
        );
      break;
    case 'stealTop': {
      const u = s.players[otherPlayer(s, id)].mainDeck.shift();
      if (u) playRevealed(s, id, u, effect);
      break;
    }
    case 'cheapCounter':
    case 'stealSpell': {
      const t = s.chain.at(-1);
      if (!t || t.id !== item.chainId) break;
      if (effect === 'cheapCounter') {
        s.chain.pop();
        const owner = t.originalOwner || t.ownerId;
        s.players[owner].trash.push(mkUnit(cardDef(t.code)!, owner));
      } else {
        t.originalOwner ??= t.ownerId;
        t.ownerId = id;
      }
      break;
    }
    case 'salvage':
    case 'exchange':
      for (const key of ids) {
        const u = p.trash.find((x) => x.iid === key);
        if (!u || !options.some((list) => list.some((o) => o.id === key))) continue;
        const d = cardDef(u.code)!;
        p.trash = p.trash.filter((x) => x !== u);
        const fresh = mkUnit(d, id);
        p.base.push(fresh);
        if (isUnit(fresh)) enter(s, p, fresh);
      }
      break;
    case 'assist': {
      const u = p.hand.find((x) => x.iid === ids[0]);
      if (!u || !field || field.controllerId !== id) break;
      const d = cardDef(u.code)!;
      if (!autoPay(s, p, { ...d, energy: Math.max(0, (d.energy || 0) - 3) })) {
        p.hand = p.hand.filter((x) => x !== u);
        field.units.push(u);
        enter(s, p, u);
      }
      break;
    }
    case 'powerBlast':
      if (field) {
        const enemies = field.units.filter((u) => isUnit(u) && u.ownerId !== id);
        hit(
          enemies,
          enemies.map(() => item.amount || 0),
        );
      }
      break;
    case 'borrow':
      if (a && locateUnit(s, a.iid)?.fromBf != null) {
        const idx = locateUnit(s, a.iid)!.fromBf!;
        a.returnTo = a.ownerId;
        a.originalOwner ??= a.ownerId;
        a.ownerId = id;
        a.exhausted = false;
        if (s.battlefields[idx].units.some((x) => isUnit(x) && x.ownerId !== id)) {
          if (!s.showdown) openShowdown(s, idx, id);
        } else takeControl(s, id, idx);
      }
      break;
    case 'open':
      if (a && field) {
        if (!s.battlefields.some((x) => !x.controllerId && !x.units.some(isUnit))) a.ganking = true;
        else if (!field.controllerId && !field.units.some(isUnit)) relocate(a, 'field');
      }
      break;
    case 'empower':
      if (a) {
        a.restoreEmpower = !!a.empowered;
        a.empowered = !a.empowered;
      }
      break;
    case 'mechs':
      team
        .filter(
          (u) =>
            copies(u, 'sfd-073-221') ||
            u.code === 'token-mech' ||
            ['Breakneck Mech', 'Mega-Mech'].includes(u.name),
        )
        .forEach((u) => u.buffT++);
      break;
    case 'army': {
      const gear = board(s).filter((x) => x.ownerId === id && isEquipment(x));
      gear.forEach((_, i) => {
        const u = token(p, 'soldier', 'Sand Soldier', 2);
        p.base.push(u);
        enter(s, p, u);
        if (i < 2) u.exhausted = false;
      });
      break;
    }
    case 'detach':
      if (a && b) {
        const g = board(s).find((x) => x.attached === a.iid);
        if (g) {
          hit([b], [might(a)]);
          if (g.attached) detachGear(s, g);
        }
      }
      break;
    case 'mines':
      if (field && bfIdx != null) {
        const bombs = board(s)
          .filter((x) => x.code === 'token-bomb' && x.ownerId === id)
          .slice(0, item.amount);
        for (const u of bombs) {
          const loc = locateUnit(s, u.iid);
          if (loc) killUnit(s, loc);
        }
        (p.mines ??= []).push({ field: bfIdx, n: bombs.length });
      }
      break;
    case 'drawCost':
      drawCards(s, id, ids.length ? 2 : 1);
      break;
    case 'doubleDamage':
      if (a) a.doubleDamage = (a.doubleDamage || 1) * 2;
      break;
    case 'nextBuff':
      p.nextBuff = true;
      break;
    case 'readyEntry':
      p.readyEntry = true;
    // Both effects create an exhausted Gold.
    case 'gold':
      p.base.push({
        ...mkUnit({ ...cardDef(code)!, code: 'token-gold', name: 'Gold', imageUrl: undefined }, id),
        exhausted: true,
      });
      break;
    case 'soldier': {
      const u = {
        ...mkUnit(
          { ...cardDef(code)!, code: 'token-soldier', name: 'Sand Soldier', imageUrl: undefined },
          id,
        ),
        tokenMight: 2,
      };
      p.base.push(u);
      enter(s, p, u);
      break;
    }
    case 'gearShot':
      if (a && b) hit([b], [cardDef(a.code)?.energy || 0]);
      break;
    case 'showShot':
    case 'discardShot': {
      const c = p.hand.find((x) => x.iid === ids[0]);
      if (!c || !b) break;
      if (effect === 'discardShot') {
        p.hand = p.hand.filter((x) => x !== c);
        p.trash.push(c);
      }
      log(s, p.name + (effect === 'discardShot' ? ' discards ' : ' reveals ') + c.name);
      hit([b], [effect === 'discardShot' ? cardDef(c.code)?.energy || 0 : might(c)]);
      break;
    }
    case 'duel':
      if (a && b) hit([a, b], [might(b), might(a)]);
      break;
    case 'six':
    case 'scatter':
      hit(
        targets,
        targets.map(() => (effect === 'six' ? 6 : 1)),
      );
      break;
    case 'recover':
    case 'revive':
      ids.forEach((key, i) => {
        if (!options[i]?.some((o) => o.id === key)) return;
        for (const player of Object.values(s.players)) {
          const u = player.trash.find((x) => x.iid === key);
          if (!u) continue;
          const d = cardDef(u.code)!;
          if (effect === 'revive' && code === 'ogn-198-298' && autoPay(s, p, { ...d, energy: 0 })) {
            log(s, 'Insufficient Power to play ' + u.name);
            return;
          }
          player.trash = player.trash.filter((x) => x !== u);
          if (effect === 'recover') leave(s, u, 'hand');
          else {
            const fresh = mkUnit(d, id);
            p.base.push(fresh);
            enter(s, p, fresh);
          }
        }
      });
      break;
    case 'ready':
      for (const u of [...board(s), ...Object.values(s.players).flatMap((x) => x.runesBoard)])
        if (ids.includes(u.iid)) u.exhausted = false;
      break;
    case 'temporary':
    case 'doubleTemporary':
      if (a) {
        if (effect === 'doubleTemporary') a.buffT += might(a);
        a.temporary = true;
      }
      break;
    case 'rescue':
      if (a) a.rescue = true;
      break;
    case 'bounceChannel':
      if (a) {
        relocate(a, 'hand');
        channel(p, 1);
      }
      break;
    case 'bounce':
      targets.forEach((u) => relocate(u, 'hand'));
      break;
    case 'home':
      targets.forEach((u) => relocate(u, 'base'));
      break;
    case 'stunBounce':
      if (a?.stunned) relocate(a, 'hand');
      else if (a) a.stunned = true;
      break;
    case 'stun':
      targets.forEach((u) => (u.stunned = true));
      break;
    case 'swap':
      if (a && b) {
        const delta = might(a) - might(b);
        a.buffT -= delta;
        b.buffT += delta;
      }
      break;
    case 'match':
      if (a && b) a.buffT += Math.max(0, might(b) - might(a));
      break;
    case 'plusOne':
    case 'plusTwo':
      targets.forEach((u) => (u.buffT += effect === 'plusOne' ? 1 : 2));
      break;
    case 'teamFive':
    case 'teamTwo':
      team.forEach((u) => (u.buffT += effect === 'teamFive' ? 5 : 2));
      break;
    case 'boost':
      if (a) {
        a.buff = true;
        p.buffBonus = (p.buffBonus || 0) + 1;
        team.forEach((x) => {
          if (x.buff) x.bonus = p.buffBonus;
        });
      }
      break;
    case 'buffAll':
      team.forEach((u) => {
        u.buff = true;
        u.bonus = p.buffBonus;
      });
      break;
    case 'extraTurn':
      (s.extraTurns ??= []).push(id);
      break;
    case 'fog':
      s.fog = true;
      break;
    case 'combatBlast':
      if (s.showdown) {
        const enemies = s.battlefields[s.showdown.bfIdx].units.filter((u) => isUnit(u) && u.ownerId !== id);
        hit(
          enemies,
          enemies.map(() => 2),
        );
      }
      break;
    case 'fragileAll':
      s.fragile = true;
      break;
    case 'fragile':
      if (a) {
        if (item.legion) killUnit(s, locateUnit(s, a.iid)!);
        else a.fragile = true;
      }
      break;
    case 'capture':
      if (a) {
        a.originalOwner ??= a.ownerId;
        a.ownerId = id;
        if (code === 'unl-140-219') a.exhausted = true;
        relocate(a, 'base');
      }
      break;
    case 'swing':
    case 'weaken':
      field?.units.filter(isUnit).forEach((u) => {
        if (u.ownerId === id) {
          if (effect === 'swing') u.buffT++;
        } else u.buffT -= Math.min(effect === 'swing' ? 1 : 2, Math.max(0, might(u) - 1));
      });
      break;
    case 'reinforce':
      if (a && field?.controllerId === id && locateUnit(s, a.iid)?.fromBf !== bfIdx) {
        a.buffT += 2;
        relocate(a, 'field');
      }
      break;
    case 'advance':
      if (a) {
        a.buff = true;
        a.bonus = p.buffBonus;
        relocate(a, 'field');
      }
      break;
    case 'charge':
      if (a && field) {
        const enemies = field.units.filter((u) => isUnit(u) && u.ownerId !== id);
        hit(
          enemies,
          enemies.map(() => might(a)),
        );
        relocate(a, 'field');
      }
      break;
    default:
      throw new Error('Missing resolver for ' + code);
  }
}

function resolveSpell(
  s: GameState,
  userId: string,
  def: CardDef,
  target: GameUnit | undefined,
  extras?: { bfIdx?: number | null; discardIid?: string; chainTarget?: ChainItem },
): void {
  const p = s.players[userId];
  for (const fx of def.fx || []) {
    const needsT = [
      'dmg',
      'kill',
      'banish',
      'buff',
      'shield',
      'stun',
      'heal',
      'ready',
      'assault',
      'tank',
      'moveHome',
      'move',
      'mightSet',
      'mightDouble',
      'prevent',
      'banishThenReturn',
      'banishOrBounce',
      'killLow',
      'dmgFromShield',
      'debuffPerExhausted',
      'buffPerTags',
    ].includes(fx.k);
    if (needsT && !target) continue;
    switch (fx.k) {
      case 'permanentBuff':
        if (target) target.buff = true;
        break;
      case 'giveGanking':
        if (target) target.ganking = true;
        break;
      case 'summonRecruit':
        recruits(s, p, 1);
        break;
      case 'channelOrDraw':
        if (p.runeDeck.length) channel(p, 1);
        else drawCards(s, userId, 1);
        break;
      case 'readyEntryDraw':
        p.readyEntry = true;
        drawCards(s, userId, 1);
        break;
      case 'fieldDamage':
        for (const x of s.battlefields.flatMap((b) => b.units).filter(isUnit)) hit(s, x, fx.n || 1, userId);
        break;
      case 'dmg': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        if (fx.dom && !(cardDef(loc.u.code)?.domains || []).includes(fx.dom)) {
          log(s, `${loc.u.name} is not ${fx.dom} — no effect.`);
          break;
        }
        const n = fx.n ?? 0;
        applyDamage(s, loc.u, n, false, userId);
        log(s, `${def.name} deals ${n} damage to ${loc.u.name}.`);
        if (loc.u.damage >= effectiveMight(loc.u, loc.ownerId !== userId)) killUnit(s, loc);
        break;
      }
      case 'kill': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        if (fx.dom && !(cardDef(loc.u.code)?.domains || []).includes(fx.dom)) {
          log(s, `${loc.u.name} is not ${fx.dom} — no effect.`);
          break;
        }
        if (fx.gear) {
          loc.remove();
          leave(s, loc.u, 'trash');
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
        if (fx.dom && !(cardDef(loc.u.code)?.domains || []).includes(fx.dom)) {
          log(s, `${loc.u.name} is not ${fx.dom} — no effect.`);
          break;
        }
        loc.remove();
        leave(s, loc.u, 'banished');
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
        unlink(s, loc.u);
        loc.u.damage = 0;
        loc.u.exhausted = false;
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
          leave(s, loc.u, 'banished');
          log(s, `${def.name} banishes ${loc.u.name} (Might ${fx.n} or less).`);
          if (loc.fromBf !== null) updateControl(s, loc.fromBf);
        } else {
          loc.remove();
          leave(s, loc.u, 'hand');
          log(s, `${def.name} returns ${loc.u.name} to its owner's hand (too strong to banish).`);
          if (loc.fromBf !== null) updateControl(s, loc.fromBf);
        }
        break;
      }
      case 'killLow': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        if (effectiveMight(loc.u, loc.ownerId !== userId) > (fx.n ?? 3)) {
          log(s, `${loc.u.name} has more than ${fx.n} Might — it survives.`);
          break;
        }
        log(s, `${def.name} kills ${loc.u.name} (Might ${fx.n} or less).`);
        killUnit(s, loc);
        break;
      }
      case 'killAll': {
        const all = [
          ...s.battlefields.flatMap((b) => b.units.map((u) => ({ u, b: b.units }))),
          ...Object.values(s.players).flatMap((pl) => pl.base.map((u) => ({ u, b: pl.base }))),
        ].filter((x) => isUnit(x.u));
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
            leave(s, loc.u, 'hand');
            log(s, `${def.name} returns ${u.name} to ${pl.name}'s hand.`);
          }
        }
        for (const bf of s.battlefields) {
          for (const u of [...bf.units]) {
            const loc = locateUnit(s, u.iid);
            if (!loc) continue;
            loc.remove();
            leave(s, loc.u, 'hand');
            log(s, `${def.name} returns ${u.name} to ${s.players[loc.ownerId].name}'s hand.`);
          }
          updateControl(s, s.battlefields.indexOf(bf));
        }
        break;
      }
      case 'buff': {
        if (!target) break;
        target.buffT += fx.n ?? 0;
        log(
          s,
          `${def.name} gives ${target.name} ${fx.n && fx.n > 0 ? '+' : ''}${fx.n ?? 0} Might this turn.`,
        );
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
        impact(s, target, target.damage);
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
        const players = Object.values(s.players);
        for (const player of players) player.trash.push(...player.hand.splice(0));
        for (const player of players) drawCards(s, player.userId, 4);
        break;
      }
      case 'catalyst': {
        const runes = p.runeDeck.splice(0, 2);
        for (const r of runes) p.runesBoard.push({ ...r, iid: crypto.randomUUID(), exhausted: true });
        if (runes.length < 2) drawCards(s, userId, 1);
        break;
      }
      case 'destroyGear': {
        const board = [
          ...Object.values(s.players).flatMap((player) => player.base),
          ...s.battlefields.flatMap((b) => b.units),
        ];
        for (const u of board.filter((c) => !isUnit(c))) {
          const loc = locateUnit(s, u.iid);
          if (loc) killUnit(s, loc);
        }
        break;
      }
      case 'enemyBlast': {
        const field = extras?.bfIdx != null ? s.battlefields[extras.bfIdx] : null;
        if (!field) break;
        const enemies = field.units.filter((u) => u.ownerId !== userId && isUnit(u));
        for (const u of enemies) applyDamage(s, u, fx.n ?? 0, false, userId);
        const lethal = enemies.filter(
          (u) => u.damage >= effectiveMight(u, field.controllerId === u.ownerId),
        );
        for (const u of lethal) {
          const loc = locateUnit(s, u.iid);
          if (loc) killUnit(s, loc);
        }
        break;
      }
      case 'readyAll': {
        const mine = [...p.base, ...s.battlefields.flatMap((b) => b.units)].filter(
          (u) => u.ownerId === userId && isUnit(u),
        );
        mine.forEach((u) => {
          u.exhausted = false;
          u.buffT += fx.n ?? 0;
        });
        log(s, `${def.name} readies ${p.name}'s units.`);
        break;
      }
      case 'aoeShield': {
        const bf = extras?.bfIdx != null ? s.battlefields[extras.bfIdx] : null;
        if (!bf) break;
        bf.units
          .filter((u) => u.ownerId === userId)
          .forEach((u) => {
            u.shieldT += fx.n ?? 0;
          });
        log(s, `${def.name} gives friendly units at ${bf.name} Shield ${fx.n} this turn.`);
        break;
      }
      case 'aoeDmgBF': {
        const bf = extras?.bfIdx != null ? s.battlefields[extras.bfIdx] : null;
        if (!bf || !bf.units.some(isUnit)) break;
        const units = bf.units.filter(isUnit);
        const share = Math.floor((fx.n ?? 0) / units.length);
        let rem = (fx.n ?? 0) - share * units.length;
        for (const u of units) {
          const dmg = share + (rem-- > 0 ? 1 : 0);
          applyDamage(s, u, dmg, false, userId);
          log(s, `${def.name} deals ${dmg} damage to ${u.name}.`);
        }
        const dead = units.filter((u) => u.damage >= effectiveMight(u, u.ownerId !== userId));
        for (const u of dead) {
          const loc = locateUnit(s, u.iid);
          if (loc) killUnit(s, loc);
        }
        break;
      }
      case 'aoeDmgBases': {
        for (const pl of Object.values(s.players)) {
          for (const u of pl.base.filter(isUnit)) {
            const loc = locateUnit(s, u.iid);
            if (!loc) continue;
            applyDamage(s, u, fx.n ?? 0, false, userId);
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
        log(
          s,
          `${def.name} prevents the next ${fx.n} damage that would be dealt to ${target.name} this turn.`,
        );
        break;
      }
      case 'mech':
        p.base.push(token(p, 'mech', 'Mech', 3));
        break;
      case 'tokenUnits': {
        const n = fx.n ?? 1;
        const might = fx.might ?? 1;
        for (let i = 0; i < n; i++) {
          p.base.push({
            iid: crypto.randomUUID(),
            code: 'token-recruit',
            name: `Recruit (${might})`,
            ownerId: userId,
            damage: 0,
            exhausted: true,
            stunned: false,
            buffT: 0,
            shieldT: 0,
            tokenMight: might,
            tankT: false,
            assaultT: 0,
            cantMove: false,
          });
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
        const n = -Object.values(s.players)
          .filter((pl) => pl.userId === userId)
          .flatMap((pl) => [...pl.base, ...pl.runesBoard])
          .filter((x) => x.exhausted).length;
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
        const source = Object.values(s.players)
          .flatMap((pl) => [...pl.base, ...s.battlefields.flatMap((b) => b.units)])
          .find((u) => u.ownerId === userId && (u.shieldT || 0) > 0);
        if (!source) {
          log(s, `${def.name} finds no shielded friendly unit — no damage.`);
          break;
        }
        const n = source.shieldT;
        applyDamage(s, loc.u, n, false, userId);
        log(s, `${def.name} deals ${n} damage (from ${source.name}'s Shield) to ${loc.u.name}.`);
        if (loc.u.damage >= effectiveMight(loc.u, loc.ownerId !== userId)) killUnit(s, loc);
        break;
      }
      case 'move': {
        if (!target || (target.ownerId !== userId && copies(target, 'ven-073-166'))) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        const owner = s.players[loc.ownerId];
        const dest = extras?.bfIdx != null ? s.battlefields[extras.bfIdx] : null;
        if (!dest && loc.fromBf !== null && blocksHome(s, loc.u, loc.fromBf)) break;
        loc.remove();
        moved(s, loc.u, loc.fromBf, extras?.bfIdx ?? null);
        if (dest) {
          dest.units.push(loc.u);
          log(s, `${def.name} moves ${loc.u.name} to ${dest.name}.`);
        } else {
          owner.base.push(loc.u);
          log(s, `${def.name} moves ${loc.u.name} to ${owner.name}'s base.`);
        }
        if (loc.fromBf !== null) updateControl(s, loc.fromBf);
        if (dest) updateControl(s, extras!.bfIdx!);
        break;
      }
      case 'bounce': {
        if (!target) break;
        const loc = locateUnit(s, target.iid);
        if (!loc) break;
        loc.remove();
        leave(s, loc.u, 'hand');
        log(s, `${def.name} returns ${loc.u.name} to ${s.players[loc.ownerId].name}'s hand.`);
        if (loc.fromBf !== null) updateControl(s, loc.fromBf);
        break;
      }
      case 'moveHome': {
        if (!target || (target.ownerId !== userId && copies(target, 'ven-073-166'))) break;
        const loc = locateUnit(s, target.iid);
        if (!loc || loc.fromBf === null || blocksHome(s, loc.u, loc.fromBf)) break;
        loc.remove();
        s.players[loc.ownerId].base.push(loc.u);
        moved(s, loc.u, loc.fromBf, null);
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
        channel(p, fx.n ?? 1);
        break;
      }
      case 'counter': {
        // targetIid here is a Chain item id
        const chainTarget = (extras as unknown as { chainTarget?: ChainItem })?.chainTarget;
        if (!chainTarget) break;
        if (fx.minPower) {
          const tDef = cardDef(chainTarget.code);
          if ((tDef?.power ?? 0) < fx.minPower) {
            log(s, `${def.name} fails — ${chainTarget.name}'s Power cost is under ${fx.minPower}.`);
            break;
          }
        }
        if (fx.condSpell) {
          const anyOpp = Object.keys(s.players).some(
            (id) => id !== userId && (s.spellsPlayed[id] || 0) > 0,
          );
          if (!anyOpp) {
            log(s, `${def.name} fails — no opponent has played a spell this turn.`);
            break;
          }
        }
        s.chain = s.chain.filter((c) => c.id !== chainTarget.id);
        const original = chainTarget.originalOwner || chainTarget.ownerId;
        s.players[original][def.code === 'unl-131-219' ? 'hand' : 'trash'].push(
          mkUnit(cardDef(chainTarget.code)!, original),
        );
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
  if (p.ready) return 'Champion selection is closed.';
  const idx = p.mainDeck.findIndex((u) => u.code === code);
  if (idx === -1) return 'That card is not in your Main Deck.';
  const def = cardDef(code);
  if (!def || def.type !== 'Unit') return 'Your chosen champion must be a unit.';
  if (
    p.legendName &&
    p.mainDeck.some((u) => eligible(p.legendName!, cardDef(u.code))) &&
    !eligible(p.legendName, def)
  )
    return 'Choose a champion matching your legend.';
  const [champ] = p.mainDeck.splice(idx, 1);
  delete p.preferredChampion;
  p.championZone.push(champ);
  if (!p.hand.length) drawCards(s, userId, OPENING_HAND);
  log(s, `${p.name} sets their chosen champion face up: ${champ.name}.`);
  return null;
}

function gearPlayed(s: GameState, p: GamePlayer, card: GameUnit) {
  const userId = p.userId,
    def = cardDef(card.code)!;
  if (def.name === "Shepherd's Heirloom") {
    p.xp++;
    refreshBonuses(s);
  }
  if (def.code === 'sfd-192-221')
    for (const x of board(s)) if (x.ownerId === userId && isUnit(x)) x.exhausted = false;
  if (isEquipment(card) && def.ability?.includes('[Quick-Draw]'))
    offer(
      s,
      userId,
      'attach',
      'Quick-Draw · Attach ' + card.name,
      board(s)
        .filter((u) => isUnit(u) && u.ownerId === userId)
        .map((u) => ({
          id: u.iid,
          label:
            choiceLabel(u).label +
            ' · ' +
            (s.battlefields.find((b) => b.units.includes(u))?.name || 'Base'),
        })),
      userId,
      1,
      undefined,
      card.iid,
    );
}
export function playCard(
  s: GameState,
  userId: string,
  iid: string,
  bfIdx: number | null,
  targetIid?: string | null,
  addCostIid?: string | null,
  discardIid?: string | null,
  selected: string[] = [],
  amount = 0,
): string | null {
  if (s.decisions?.length) return 'Finish the pending decision first.';
  if (s.status !== 'playing') return 'The game is not running.';
  const p = s.players[userId];
  if (!p) return 'Only seated players may play.';
  if (bfIdx !== null && (!Number.isInteger(bfIdx) || !s.battlefields[bfIdx])) return 'Invalid battlefield.';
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
    if (s.awaiting[0] !== userId) return 'You are not waiting to act on the Chain.';
    if (!def.kw.reaction)
      return 'Only cards with [Reaction] can be played while something waits on the Chain.';
    window = 'chain';
  } else if (s.showdown) {
    if (s.showdown.focusId !== userId) return `Focus is with ${s.players[s.showdown.focusId]?.name}.`;
    if (!def.kw.action && !def.kw.reaction)
      return 'Only cards with [Action] or [Reaction] can be played during a showdown.';
    window = 'showdown';
  } else {
    if (s.status !== 'playing' || s.phase !== 'main') return 'You can play cards only in your Main Phase.';
    if (s.activePlayer !== userId) return 'Not your turn.';
    window = 'main';
  }

  const energy = energyCost(def, p);
  const cost = `${energy} Energy${def.power ? ` + ${def.power} ${def.domains.join('/')} Power` : ''}`;

  if (def.type === 'Unit') {
    if (bfIdx !== null && s.battlefields[bfIdx].code === 'sfd-216-221')
      return 'Units cannot be played here.';
    if (
      def.code === 'sfd-015-221' &&
      (bfIdx === null || (s as GameState & WithConquered).conquered?.[bfIdx] !== userId)
    )
      return 'Choose a battlefield you conquered this turn.';
    const err = autoPay(s, p, { ...def, energy });
    if (err) return err;
    if (fromChampion) p.championZone = p.championZone.filter((u) => u.iid !== iid);
    else p.hand = p.hand.filter((u) => u.iid !== iid);
    p.played = (p.played || 0) + 1;
    if (bfIdx !== null && s.battlefields[bfIdx]) {
      const bf = s.battlefields[bfIdx];
      const enemyThere = bf.units.some((u) => isUnit(u) && u.ownerId !== userId);
      bf.units.push(card);
      enter(s, p, card);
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
      enter(s, p, card);
    }
    return null;
  }

  if (def.type === 'Spell') {
    if (!def.fx?.length) return `${def.name}'s effect is not implemented yet.`;
    const rule = rules[def.code];
    const illegal = validateChoices(s, userId, def.code, iid, cardDef, selected, bfIdx);
    if (illegal) return illegal;
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1000) return 'Invalid amount.';
    if (rule?.effect === 'blinkMany') amount = selected.length;
    if ((rule?.effect === 'powerBlast' || rule?.effect === 'blinkMany') && amount > p.runesBoard.length)
      return 'Not enough runes.';
    if (
      rule?.effect === 'mines' &&
      (amount < 1 ||
        amount > board(s).filter((x) => x.ownerId === userId && x.code === 'token-bomb').length)
    )
      return 'Choose a valid number of Bombs.';
    if (rule?.effect === 'exchange') {
      const d = cardDef(locateUnit(s, selected[0])!.u.code),
        other = cardDef(p.trash.find((x) => x.iid === selected[1])!.code)!;
      if ((other.energy || 0) > (d?.energy || 0) || (other.power || 0) > (d?.power || 0))
        return 'That unit costs too much.';
    }
    if (rule?.effect === 'cheapCounter' || rule?.effect === 'stealSpell') {
      const t = s.chain.at(-1);
      if (!t || t.equipIid || (rule.effect === 'cheapCounter' && (cardDef(t.code)?.energy || 0) > 4))
        return 'Choose a legal spell on the chain.';
    }
    if (!rule && selected.length) return 'Unexpected choices.';
    if (def.fx.some((f) => f.k === 'counter')) {
      const top = s.chain.at(-1);
      if (!top || top.equipIid) return 'There is no spell to counter.';
      const d = cardDef(top.code)!;
      if (def.code === 'ogn-045-298' && ((d.energy || 0) > 4 || (d.power || 0) > 1))
        return 'Spell exceeds the counter limit.';
      if (def.code === 'rad-041-167' && (d.power || 0) < 2)
        return 'Choose a spell costing at least two Power.';
    }
    if (rule?.effect === 'combatBlast' && !s.showdown) return 'There is no combat.';
    let target: GameUnit | undefined;
    if (def.needUnit) {
      if (!targetIid) return `${def.name} needs a target unit — pick one on the board.`;
      const loc = locateUnit(s, targetIid);
      if (!loc) return 'That target is not on the board.';
      if (def.fx.some((f) => f.gear) ? isUnit(loc.u) : !isUnit(loc.u)) return 'Wrong target type.';
      if (def.fx.some((f) => f.dom && !cardDef(loc.u.code)?.domains.includes(f.dom)))
        return 'Wrong target domain.';
      if (def.unitScope === 'friendly' && loc.ownerId !== userId)
        return `${def.name} needs a friendly unit.`;
      if (def.unitScope === 'enemy' && loc.ownerId === userId) return `${def.name} needs an enemy unit.`;
      if (def.fx.some((f) => f.bf) && loc.fromBf === null)
        return `${def.name} can only target a unit at a battlefield.`;
      const maxMight = def.fx.find((f) => f.maxMight)?.maxMight;
      if (maxMight !== undefined && effectiveMight(loc.u, false) > maxMight)
        return `${def.name} needs a unit with ${maxMight} Might or less.`;
      target = loc.u;
    }
    if (def.needBf && (bfIdx === null || !s.battlefields[bfIdx]))
      return `${def.name} needs a battlefield — pick one.`;
    const costId = def.addCost ? addCostIid : rule?.effect === 'drawCost' ? selected[0] : null;
    const payer = costId ? locateUnit(s, costId)?.u : null;
    if (
      (def.addCost || costId) &&
      (!payer || !isUnit(payer) || payer.ownerId !== userId || payer.exhausted)
    )
      return 'Choose a ready friendly unit to exhaust.';
    const chosen = new Set([...selected, ...(target ? [target.iid] : [])]);
    let tax = 0;
    for (const x of board(s))
      if (x.ownerId !== userId && chosen.has(x.iid)) tax += copies(x, 'sfd-102-221');
    const err = autoPay(s, p, { ...def, extraPower: tax }, payer);
    if (err) return err;
    if (payer) payer.exhausted = true;
    if (rule?.effect === 'exchange') killUnit(s, locateUnit(s, selected[0])!);
    if (rule?.effect === 'powerBlast' || rule?.effect === 'blinkMany')
      for (const r of p.runesBoard.splice(0, amount))
        p.runeDeck.push({ code: r.code, name: r.name, domain: r.domain });
    p.hand = p.hand.filter((u) => u.iid !== iid);
    // The spell goes on the Chain and waits — reactions may answer it (LIFO).
    const item: ChainItem = {
      id: crypto.randomUUID(),
      code: def.code,
      name: def.name,
      ownerId: userId,
      fx: def.fx,
      selected,
      amount,
      chainId: s.chain.at(-1)?.id,
      legion: !!p.played,
      targetIid: targetIid || undefined,
      addCostIid: addCostIid || undefined,
      bfIdx: def.needBf || rule?.field ? bfIdx : undefined,
      discardIid: discardIid || undefined,
    };
    p.played = (p.played || 0) + 1;
    s.chain.push(item);
    for (const x of board(s).filter((x) => x.ownerId === userId)) {
      if (x.code === 'ogn-103-298') x.buffT++;
      if (x.code === 'sfd-142-221' && (target === x || selected.includes(x.iid))) drawCards(s, userId, 1);
    }
    if (p.legendCode === 'ogs-021-024' && (def.energy || 0) >= 5) drawCards(s, userId, 1);
    s.spellsPlayed[userId] = (s.spellsPlayed[userId] || 0) + 1;
    log(s, `${p.name} plays ${def.name} (cost ${cost}) — it waits on the Chain.`);
    // Priority: the caster may add another Reaction first, then the other players.
    s.awaiting = [userId, ...Object.keys(s.players).filter((id) => id !== userId)];
    if (window === 'showdown' && s.showdown) s.showdown.passed = 0;
    return null;
  }

  if (def.type === 'Gear') {
    if (!def.kw.deploy && bfIdx !== null) return 'Play this gear at base.';
    if (def.kw.deploy && (bfIdx === null || !s.battlefields[bfIdx]))
      return 'Deploy this gear at a battlefield.';
    const err = autoPay(s, p, def);
    if (err) return err;
    p.hand = p.hand.filter((u) => u.iid !== iid);
    p.played = (p.played || 0) + 1;
    card.exhausted = false; // rule: gear enters play ready
    if (def.kw.deploy && bfIdx !== null && s.battlefields[bfIdx]) {
      s.battlefields[bfIdx].units.push(card);
      log(s, `${p.name} deploys ${def.name} to ${s.battlefields[bfIdx].name}.`);
    } else {
      p.base.push(card);
      log(s, `${p.name} plays ${def.name} to their base (cost ${cost}).`);
    }
    gearPlayed(s, p, card);
    for (const x of board(s)) if (x.ownerId === userId && x.code === 'ogn-091-298') x.exhausted = false;
    if (isEquipment(card) && !def.ability?.includes('[Quick-Draw]'))
      log(s, 'Select Equip at base to attach ' + def.name + ' to a friendly unit.');
    if (
      !isEquipment(card) &&
      !def.fx?.length &&
      !def.kw.deploy &&
      !powerGear.has(def.code) &&
      def.code !== 'ogn-098-298'
    )
      log(s, def.name + ' has manual gear abilities.');
    return null;
  }

  return `${def.name} is a ${def.type} — not playable yet.`;
}

const otherPlayer = (s: GameState, id: string): string =>
  Object.keys(s.players).find((x) => x !== id) || id;

/** Priority pass: everyone passing in a row resolves the newest Chain item (LIFO);
 *  in a showdown with no Chain, passing moves Focus to the other player. */
export function passPriority(s: GameState, userId: string): string | null {
  if (s.decisions?.length) return 'Finish the pending decision first.';
  if (s.status !== 'playing') return 'The match is not running.';
  const inAwaiting = s.awaiting[0] === userId;
  const isFocus = !!s.showdown && s.showdown.focusId === userId && s.chain.length === 0;
  if (!inAwaiting && !isFocus) return 'You are not waiting to act.';
  if (inAwaiting) s.awaiting = s.awaiting.filter((x) => x !== userId);
  if (s.awaiting.length > 0) return null;
  if (s.chain.length > 0) {
    const item = s.chain[s.chain.length - 1];
    s.chain.pop();
    const owner = s.players[item.originalOwner || item.ownerId];
    const def = cardDef(item.code);
    log(s, `${item.name} resolves.`);
    if (item.equipIid) {
      const gear = locateUnit(s, item.equipIid)?.u;
      const unit = locateUnit(s, item.targetIid!)?.u;
      if (item.trigger === 'Zero Drive') replayDrive(s, owner, item.equipIid);
      else if (
        gear &&
        gear.ownerId === item.ownerId &&
        unit &&
        unit.ownerId === item.ownerId &&
        isUnit(unit) &&
        (item.trigger === 'Weaponmaster' || !gear.attached)
      ) {
        if (item.trigger === 'Weaponmaster') resolveWeapon(s, owner, gear, unit);
        else attachGear(s, gear, unit);
      } else log(s, 'Equip no longer has a legal source or target.');
      if (s.decisions?.length) s.pendingPass = userId;
      else afterSpell(s, userId);
      return null;
    }
    let target: GameUnit | undefined;
    let chainTarget: ChainItem | undefined;
    if (def?.fx?.some((f) => f.k === 'counter')) {
      // A counter targets the newest spell still waiting on the Chain.
      chainTarget = s.chain[s.chain.length - 1];
      if (item.chainId && chainTarget?.id !== item.chainId) chainTarget = undefined;
      if (!chainTarget) log(s, `${item.name} fizzles — nothing is left on the Chain to counter.`);
    } else if (item.targetIid) {
      target = locateUnit(s, item.targetIid)?.u;
      if (target && def) {
        const loc = locateUnit(s, target.iid)!;
        if (
          (def.unitScope === 'friendly' && target.ownerId !== item.ownerId) ||
          (def.unitScope === 'enemy' && target.ownerId === item.ownerId) ||
          def.fx?.some(
            (f) =>
              (f.bf && loc.fromBf === null) ||
              (f.maxMight !== undefined && effectiveMight(loc.u, false) > f.maxMight),
          )
        )
          target = undefined;
      }
      if (!target) log(s, `${item.name}'s target is gone — it does nothing.`);
    }
    if (item.code === 'unl-125-219') {
      const p = s.players[item.ownerId];
      if (p.hand.length)
        offer(s, p.userId, 'lunar', 'Discard one to draw two', p.hand.map(choiceLabel), p.userId);
      else drawCards(s, p.userId, 2);
    } else if (def && rules[item.code]) resolveAdvanced(s, item);
    else if (def && (target || chainTarget || !def.needUnit)) {
      resolveSpell(s, item.ownerId, { ...def, fx: item.fx }, target, {
        bfIdx: item.bfIdx ?? null,
        discardIid: item.discardIid,
        chainTarget,
      });
    }
    if (['extraTurn', 'blinkShot'].includes(rules[item.code]?.effect) && def)
      (owner.banished ??= []).push(mkUnit(def, owner.userId));
    else
      owner.trash.push({
        iid: item.id,
        code: item.code,
        name: item.name,
        ownerId: owner.userId,
        damage: 0,
        exhausted: false,
        stunned: false,
        buffT: 0,
        shieldT: 0,
        tankT: false,
        assaultT: 0,
        cantMove: false,
      });
    if (s.decisions?.length) s.pendingPass = userId;
    else afterSpell(s, userId);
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
    const starterUnits = bf.units.filter((u) => isUnit(u) && u.ownerId === sd.starterId);
    const enemyUnits = bf.units.filter((u) => isUnit(u) && u.ownerId !== sd.starterId);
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
  for (const u of [...bf.units]) {
    if (!isUnit(u) || !bf.units.includes(u)) continue;
    const enemies = () => bf.units.filter((x) => isUnit(x) && x.ownerId !== u.ownerId);
    for (let n = copies(u, 'sfd-190-221'); n > 0; n--) for (const e of enemies()) hit(s, e, 2, u.ownerId);
    for (let n = copies(u, 'sfd-016-221'); n > 0; n--)
      offer(
        s,
        u.ownerId,
        'bow',
        'Recurve Bow · Deal 2 to an enemy here',
        enemies().map(choiceLabel),
        u.iid,
      );
    if (u.ownerId === starterId && ['ven-041-166', 'ven-171-166'].includes(u.code) && u.equipment?.length)
      offer(
        s,
        u.ownerId,
        'riven',
        'Riven · Deal ' + 2 * u.equipment.length + ' to an enemy here',
        enemies().map(choiceLabel),
        u.iid,
      );
  }
  for (const u of playerUnitsAt(s, bfIdx, starterId)) {
    const enemies = bf.units.filter((x) => isUnit(x) && x.ownerId !== starterId);
    if (['ogn-238-298', 'ogn-238a-298', 'ven-184-166', 'ogn-130-298'].includes(u.code)) {
      const stun = u.code !== 'ogn-130-298';
      offer(
        s,
        starterId,
        stun ? 'stunOne' : 'hitOne',
        stun ? 'Stun an enemy here' : 'Deal 1 to an enemy here',
        enemies.map(choiceLabel),
        starterId,
      );
    }
    if (u.code === 'ogn-148-298') for (const enemy of enemies) hit(s, enemy, 3, u.ownerId);
    if (u.code === 'ven-020-166')
      offer(
        s,
        starterId,
        'readyOne',
        'Ready another friendly unit',
        board(s)
          .filter((x) => x !== u && x.ownerId === starterId && isUnit(x))
          .map(choiceLabel),
        starterId,
      );
    if (u.code === 'ogn-159-298')
      for (const x of [...bf.units])
        if (isUnit(x) && x.ownerId !== starterId && x.damage > 0) killUnit(s, locateUnit(s, x.iid)!);
  }
  s.showdown = { bfIdx, starterId, focusId: starterId, passed: 0 };
  s.awaiting = [];
  log(s, `⚔ Showdown begins at ${bf.name} — Focus: ${s.players[starterId]?.name}.`);
}

/** Legend activated ability: [Action][>] cost: effect. Cost is exhausting the Legend (+ Energy). */
export function legendAbility(
  s: GameState,
  userId: string,
  targetIid?: string | null,
  discardIid?: string | null,
): string | null {
  if (s.decisions?.length) return 'Finish the pending decision first.';
  if (s.status !== 'playing' || s.phase !== 'main' || s.chain.length)
    return 'Finish the current chain first.';
  const p = s.players[userId];
  if (!p) return 'Only seated players may act.';
  if (
    s.showdown
      ? s.showdown.focusId !== userId ||
        !['ven-147-166', 'ven-193-166', 'ven-193-star-166'].includes(p.legendCode || '')
      : s.activePlayer !== userId
  )
    return 'Not your action window.';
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
    if (!loc || !isUnit(loc.u)) return 'That target is not on the board.';
    if (def.act.unitScope === 'enemy' && loc.ownerId === userId) return 'Choose an enemy unit.';
    if (def.act.unitScope === 'friendly' && loc.ownerId !== userId) return 'That is not a friendly unit.';
    target = loc.u;
  }
  let discard: GameUnit | undefined;
  if (def.act.fx.some((f) => f.k === 'discard')) {
    discard = discardIid ? p.hand.find((u) => u.iid === discardIid) : p.hand[0];
    if (!discard) return 'Choose a card from your hand to discard.';
  }
  if (def.act.energy) {
    const err = autoPay(s, p, {
      energy: def.act.energy,
      power: 0,
      might: null,
      domains: [],
    } as unknown as CardDef);
    if (err) return err;
  }
  if (s.showdown) s.showdown.passed = 0;
  if (def.act.exhaust) p.legendExhausted = true;
  log(s, `${p.name} uses ${def.name}'s ability (cost: ${costParts.join(' + ') || 'none'}).`);
  resolveSpell(s, userId, { ...def, fx: def.act.fx }, target, { discardIid: discard?.iid });
  return null;
}

function blocksHome(s: GameState, u: GameUnit, from: number) {
  return (
    u.code === 'unl-111-219' ||
    s.battlefields[from].code === 'ogn-295-298' ||
    board(s).some((x) => x.code === 'sfd-014-221')
  );
}
function moved(s: GameState, u: GameUnit, from: number | null, to: number | null) {
  followGear(s, u, to);
  if (from === to) return;
  const p = s.players[u.ownerId];
  if (to !== null) u.buffT += 2 * copies(u, 'ven-011-166');
  recruits(s, p, copies(u, 'sfd-153-221'), to === null ? p.base : s.battlefields[to].units);
  refreshBonuses(s);
  if (from !== null && s.battlefields[from].code === 'ogn-277-298') u.buffT++;
  if (u.code === 'sfd-048-221') drawCards(s, p.userId, 1);
  if (u.code === 'sfd-130-221') p.base.push(token(p, 'gold', 'Gold'));
  if (u.code === 'ogn-222-298' && to !== null) recruits(s, p, 1, s.battlefields[to].units);
}
export function moveUnit(s: GameState, userId: string, iid: string, bfIdx: number | null): string | null {
  if (s.decisions?.length) return 'Finish the pending decision first.';
  if (s.chain.length) return 'Resolve the chain before moving.';
  if (s.showdown) return "Units can't move while a showdown is happening.";
  if (s.status !== 'playing' || s.phase !== 'main') return 'You can move only in your Main Phase.';
  if (s.activePlayer !== userId) return 'Not your turn.';
  const p = s.players[userId];
  let unit: GameUnit | undefined = p.base.find((u) => u.iid === iid);
  let from: 'base' | number = 'base';
  if (!unit) {
    for (let i = 0; i < s.battlefields.length; i++) {
      const u = s.battlefields[i].units.find((x) => x.iid === iid && x.ownerId === userId);
      if (u) {
        unit = u;
        from = i;
        break;
      }
    }
  }
  if (!unit || !isUnit(unit)) return 'That unit is not on your board.';
  if (bfIdx !== null && !s.battlefields[bfIdx]) return 'Choose an existing battlefield.';
  if ((bfIdx === null && from === 'base') || bfIdx === from) return 'Choose a different destination.';
  if (
    from !== 'base' &&
    bfIdx !== null &&
    s.battlefields[bfIdx].code !== 'unl-t01' &&
    !canCross(
      unit,
      cardDef(unit.code)?.ability || '',
      s.battlefields[from].code,
      s.battlefields[from].units,
    )
  )
    return 'Moving between battlefields requires Ganking.';
  if (from !== 'base' && bfIdx === null && blocksHome(s, unit, from))
    return 'This unit cannot move to base.';
  if (unit.exhausted)
    return `${unit.name} is exhausted — a unit's move costs an exhaust, so it moves once per turn.`;
  if (unit.cantMove) return `${unit.name} can't move this turn.`;
  unit.exhausted = true; // rule: a unit's own move costs an exhaust

  if (bfIdx === null) {
    if (from === 'base') return 'Already at your base.';
    const bf = s.battlefields[from as number];
    bf.units = bf.units.filter((u) => u.iid !== iid);
    p.base.push(unit);
    moved(s, unit, from, null);
    log(s, `${p.name} moves ${unit.name} back to their base.`);
    updateControl(s, from as number);
    return null;
  }
  const bf = s.battlefields[bfIdx];
  if (from === 'base') {
    p.base.splice(p.base.indexOf(unit), 1);
  } else {
    s.battlefields[from as number].units = s.battlefields[from as number].units.filter(
      (u) => u.iid !== iid,
    );
    updateControl(s, from as number);
  }
  const enemyThere = bf.units.some((u) => isUnit(u) && u.ownerId !== userId);
  bf.units.push(unit);
  moved(s, unit, from === 'base' ? null : from, bfIdx);
  log(s, p.name + ' moves ' + unit.name + ' to ' + bf.name + '.');
  if (enemyThere) openShowdown(s, bfIdx, userId);
  else if (bf.controllerId !== userId) takeControl(s, userId, bfIdx);
  checkWin(s);
  return null;
}

function takeControl(s: GameState, userId: string, bfIdx: number): void {
  const bf = s.battlefields[bfIdx];
  if (bf.controllerId === userId) return;
  bf.controllerId = userId;
  const p = s.players[userId];
  if (p.legendCode === 'ogs-023-024' && playerUnitsAt(s, bfIdx, userId).length >= 4)
    drawCards(s, userId, 2);
  for (const u of playerUnitsAt(s, bfIdx, userId)) {
    u.conqueredTurn = s.turn;
    scoreGear(s, p, u, false);
    if (['unl-222-219', 'sfd-069-221'].includes(u.code)) p.base.push(token(p, 'gold', 'Gold'));
    if (u.code === 'unl-027-219')
      offer(
        s,
        userId,
        'plusEight',
        'Give a friendly unit +8 Might',
        board(s)
          .filter((x) => isUnit(x) && x.ownerId === userId)
          .map(choiceLabel),
        userId,
      );
  }
  if (bf.code === 'sfd-217-221') {
    drawCards(
      s,
      userId,
      s.battlefields.filter((other) => other !== bf && other.controllerId === userId).length,
    );
  }
  if (!conqueredThisTurn(s, bfIdx)) {
    p.score += 1;
    log(s, `${p.name} CONQUERS ${bf.name}: +1 point (score ${p.score}).`);
    bf.units
      .filter((u) => u.ownerId === userId)
      .forEach((u) => {
        const kw = cardDef(u.code)?.kw;
        if (kw?.hunt) {
          p.xp += kw.hunt;
          log(s, `${u.name} [Hunt ${kw.hunt}] — ${p.name} gains ${kw.hunt} XP.`);
        }
      });
    markConquered(s, bfIdx);
    checkWin(s);
  }
}

// once-per-turn-per-battlefield conquer tracking
interface WithConquered {
  conquered?: Record<number, string>;
}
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
  if (!bf.units.some((u) => isUnit(u) && u.ownerId === bf.controllerId)) bf.controllerId = null;
}

export function resolveCombat(s: GameState, bfIdx: number, attackerId: string): void {
  const bf = s.battlefields[bfIdx];
  const { atk, def, strength, atkMight, defMight } = combat(
    bf.units,
    attackerId,
    cardDef,
    bf.code,
    s.players,
  );
  const defenderId = def[0]?.ownerId;
  if (!defenderId) return;
  log(
    s,
    `Combat at ${bf.name}: attacker ${s.players[attackerId].name} ${atkMight} Might vs defender ${s.players[defenderId].name} ${defMight} Might.`,
  );

  // Assign damage: attacker first, lethal-first; Tank units must be assigned first.
  const assign = (dmg: number, targets: GameUnit[], defending: boolean): number => {
    const order = (defending ? atk : def).some((x) => x.code === 'ven-004-166')
      ? targets
      : [...targets.filter((u) => isTank(u, cardDef)), ...targets.filter((u) => !isTank(u, cardDef))];
    let left = dmg;
    for (const t of order) {
      if (left <= 0) break;
      const need = Math.max(0, strength(t, defending) - t.damage);
      const give = Math.min(need, left); // must give lethal before moving on (Tank first)
      applyDamage(s, t, give, true);
      left -= give;
    }
    return left;
  };
  const excess = assign(atkMight, def, true); // attacker splits among defenders
  assign(defMight, atk, false); // defender splits among attackers
  log(s, `Damage dealt simultaneously.`);

  // Deaths: damage >= Might (checked with defender bonuses, since Might "as it is now").
  const dead = bf.units.filter(
    (u) => isUnit(u) && u.damage > 0 && u.damage >= strength(u, u.ownerId !== attackerId),
  );
  const pDef = s.players[defenderId];
  for (const u of dead) killUnit(s, locateUnit(s, u.iid)!);
  // Combat cleanup: every unit on the board heals.
  for (const b of s.battlefields)
    b.units.forEach((u) => {
      u.damage = 0;
    });
  log(s, `Combat cleanup — all units heal.`);

  // Control: side with surviving units takes/holds the battlefield.
  const atkLeft = playerUnitsAt(s, bfIdx, attackerId);
  const defLeft = bf.units.filter((u) => isUnit(u) && u.ownerId !== attackerId);
  const victor =
    atkLeft.length && !defLeft.length
      ? attackerId
      : defLeft.length && !atkLeft.length
        ? defenderId
        : undefined;
  if (victor && ['sfd-185-221', 'sfd-242-221'].includes(s.players[victor].legendCode || ''))
    drawCards(s, victor, 1);
  if (atkLeft.length && !defLeft.length && bf.controllerId !== attackerId) {
    if (excess >= 3)
      for (const u of atkLeft)
        if (copies(u, 'unl-188-219')) drawCards(s, attackerId, copies(u, 'unl-188-219'));
    takeControl(s, attackerId, bfIdx);
  } else if (!atkLeft.length && !defLeft.length) {
    bf.controllerId = null;
    log(s, `Everyone died — ${bf.name} is uncontrolled.`);
  } else if (defLeft.length) {
    log(s, `${pDef.name} defends ${bf.name}.`);
  }
  checkWin(s);
}

function finish(s: GameState, p: GamePlayer, message: string) {
  s.status = 'gameover';
  s.winnerId = p.userId;
  s.decisions = [];
  s.pendingPass = undefined;
  s.awaiting = [];
  s.showdown = null;
  log(s, message);
}
export function checkWin(s: GameState): void {
  refreshBonuses(s);
  if (s.status !== 'playing') return;
  for (const p of Object.values(s.players)) {
    if (p.score >= VICTORY_SCORE) {
      finish(s, p, `★ ${p.name} wins with ${p.score} points (Victory Score ${VICTORY_SCORE})!`);
      return;
    }
  }
}
