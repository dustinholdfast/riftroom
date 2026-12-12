import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User, Deck, DeckCard } from './api';
import { api, roomWsUrl } from './api';

// ---- Room/tabletop state (freeform mode) ----
interface CardInstance { iid: string; code: string; name: string; imageUrl?: string; faceDown?: boolean }
interface Zone { cards: CardInstance[] }
interface PlayerState { id: string; name: string; online: boolean; deck: Zone; hand: Zone; battlefield: Zone; trash: Zone; resources: Zone; legend: Zone }
interface RoomState { code: string; createdAt: number; hostId: string; players: Record<string, PlayerState>; spectators: { id: string; name: string }[]; log: { t: number; text: string }[]; chat: { t: number; from: string; text: string }[] }
type ZoneName = 'deck' | 'hand' | 'battlefield' | 'trash' | 'resources' | 'legend';
const ZONES: ZoneName[] = ['deck', 'hand', 'battlefield', 'trash', 'resources', 'legend'];
const ZONE_LABELS: Record<ZoneName, string> = { deck: 'Deck', hand: 'Hand', battlefield: 'Battlefield', trash: 'Trash', resources: 'Resources', legend: 'Legend' };

// ---- Game state (rules engine mirror of src/worker/game.ts) ----
interface GameUnit { iid: string; code: string; name: string; imageUrl?: string; ownerId: string; damage: number; exhausted: boolean; stunned: boolean; buffT: number; shieldT: number }
interface RuneOnBoard { iid: string; code: string; name: string; domain: string; exhausted: boolean }
interface GamePlayer { userId: string; name: string; legendCode: string | null; legendName: string | null; base: GameUnit[]; mainDeck: GameUnit[]; hand: GameUnit[]; trash: GameUnit[]; championZone: GameUnit[]; runeDeck: { code: string; name: string; domain: string }[]; runesBoard: RuneOnBoard[]; score: number; xp: number; ready: boolean; mulliganTaken: boolean; firstTurnDone: boolean }
interface Battlefield { code: string; name: string; imageUrl?: string; controllerId: string | null; units: GameUnit[] }
interface GameState { status: 'setup' | 'playing' | 'gameover'; phase: string; turn: number; activePlayer: string; firstPlayerId: string; winnerId: string | null; battlefields: Battlefield[]; players: Record<string, GamePlayer>; log: { t: number; text: string }[] }
interface CardRow { code: string; name: string; subtitle?: string; fullName?: string; set?: string; type: string; energy: number | null; power: number | null; might: number | null; domains: string[]; kw?: Record<string, unknown>; fx?: { k: string; n?: number; bf?: boolean }[]; target?: boolean; ability?: string; imageUrl?: string }
type Defs = Record<string, CardRow>;
let cardsCache: CardRow[] | null = null;
async function loadCards(): Promise<CardRow[]> {
  if (!cardsCache) cardsCache = await (await fetch('/cards.json')).json();
  return cardsCache as CardRow[];
}
const DOMAIN_COLORS: Record<string, string> = {
  Calm: '#5aa2e8', Fury: '#d9604f', Body: '#7fb069', Mind: '#9b7ede',
  Order: '#e0a63c', Chaos: '#d16ba5', Colorless: '#8fa3ba',
};

export function RoomView({ code, user }: { code: string; user: User }) {
  const [state, setState] = useState<RoomState | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [connected, setConnected] = useState(false);
  const [chatText, setChatText] = useState('');
  const [error, setError] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const deckRef = useRef<DeckCard[] | null>(null);

  const send = useCallback((msg: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) wsRef.current.send(JSON.stringify(msg));
  }, []);

  useEffect(() => {
    let cancelled = false;
    let ws: WebSocket | null = null;
    (async () => {
      // Pick the player's selected deck (falls back to most recent) to load into the room.
      try {
        const d = (await api.decks()) as { decks: Deck[] };
        if (!cancelled && d.decks.length) {
          let picked: string | null = null;
          try { picked = localStorage.getItem('riftroom_selected_deck'); } catch { /* private mode */ }
          const deck = d.decks.find((x) => x.id === picked) || d.decks[0];
          deckRef.current = deck.cards;
        }
      } catch { /* no deck — connect empty */ }
      if (cancelled) return;
      ws = new WebSocket(roomWsUrl(code, user.name, deckRef.current));
      wsRef.current = ws;
      ws.onopen = () => setConnected(true);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'state') { setState(msg.state); if (msg.game !== undefined) setGame(msg.game); }
          else if (msg.type === 'game') setGame(msg.game);
          else if (msg.type === 'error') { setError(msg.message); setTimeout(() => setError(''), 6000); }
        } catch { /* ignore */ }
      };
      ws.onclose = () => setConnected(false);
      ws.onerror = () => setConnected(false);
    })();
    return () => { cancelled = true; ws?.close(); };
  }, [code, user.name]);

  const players = useMemo(() => (state ? Object.values(state.players) : []), [state]);
  const me = players.find((p) => p.id === user.id);
  const others = players.filter((p) => p.id !== user.id);

  if (!state) return <p className="wrap">{connected ? 'Loading room…' : 'Connecting to room…'}</p>;

  return (
    <div className="wrap" style={{ paddingTop: 20 }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <div className="row">
          <h2 style={{ margin: 0 }}>Room</h2>
          <span className="roomcode">{code}</span>
          <span className="badge">{connected ? '● connected' : '○ reconnecting…'}</span>
        </div>
        <div className="row">
          {!game && <button className="primary" onClick={() => send({ type: 'game_start' })}>Start game</button>}
          {game && <button onClick={() => send({ type: 'game_start' })}>Restart game</button>}
          {game && (
            <button className="primary" onClick={() => send({ type: 'game_end_turn' })}
              disabled={game.status !== 'playing' || game.phase !== 'main' || game.activePlayer !== user.id}>
              End turn
            </button>
          )}
        </div>
      </div>
      {error && <div className="error" style={{ marginBottom: 8 }}>{error}</div>}

      {game ? (
        <div className="room-grid">
          <div>
            <GameView game={game} userId={user.id} send={send} />
          </div>
          <SidePanel state={state} game={game} chatText={chatText} setChatText={setChatText} send={send} />
        </div>
      ) : (
        <div className="room-grid">
          <div>
            {me && <PlayerPanel p={me} isMe send={send} />}
            {others.map((p) => <PlayerPanel key={p.id} p={p} send={send} />)}
            <p className="note">Freeform tabletop mode. Click <b>Start game</b> to play with the real Riftbound rules engine.</p>
          </div>
          <SidePanel state={state} chatText={chatText} setChatText={setChatText} send={send} />
        </div>
      )}
    </div>
  );
}

function SidePanel({ state, game, chatText, setChatText, send }: { state: RoomState; game?: GameState | null; chatText: string; setChatText: (s: string) => void; send: (m: object) => void }) {
  return (
    <div>
      <div className="card" style={{ padding: 12 }}>
        <h3 style={{ marginTop: 0 }}>Chat &amp; log</h3>
        <div className="chatlog">
          {game?.log.map((l, i) => <div key={`g${i}`}>{l.text}</div>)}
          {state.log.map((l, i) => <div key={`l${i}`} className="logline">{new Date(l.t).toLocaleTimeString()} — {l.text}</div>)}
          {state.chat.map((c, i) => <div key={`c${i}`}><span className="from">{c.from}: </span>{c.text}</div>)}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); if (chatText.trim()) { send({ type: 'chat_send', text: chatText }); setChatText(''); } }}>
          <div className="row" style={{ marginTop: 8 }}>
            <input value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Say something…" />
            <button type="submit">Send</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------------- Rules-engine game view ----------------
const PHASE_LABEL: Record<string, string> = {
  awaken: '1. Awaken', beginning: '2. Beginning (hold scoring)', channel: '3. Channel',
  draw: '4. Draw', main: '5. Main', ending: '6. Ending',
};
const VICTORY_SCORE = 8;

function TurnStrip({ game, userId }: { game: GameState; userId: string }) {
  return (
    <div className="turnstrip">
      <div><b>Turn {game.turn}</b> · <span style={{ color: 'var(--accent-2)', fontWeight: 600 }}>{PHASE_LABEL[game.phase] || game.phase}</span></div>
      <div className="row" style={{ gap: 10 }}>
        {Object.values(game.players).map((p) => (
          <span key={p.userId} className={`badge ${game.activePlayer === p.userId ? '' : ''}`}
            style={game.activePlayer === p.userId ? { borderColor: 'var(--accent-2)', color: 'var(--accent-2)' } : { opacity: 0.6 }}>
            {p.name}{p.userId === userId ? ' (you)' : ''}{game.activePlayer === p.userId ? ' — acting' : ''}
          </span>
        ))}
        <span className="note">First to {VICTORY_SCORE}</span>
      </div>
    </div>
  );
}

/** Circular victory track 0–8, like the physical playmat: ring of 0–7, 8 in the center. */
function ScoreWheel({ game, userId }: { game: GameState; userId: string }) {
  const mine = game.players[userId]?.score ?? 0;
  const theirs = Math.max(0, ...Object.values(game.players).filter((p) => p.userId !== userId).map((p) => p.score));
  const C = 75, R = 56;
  const ring = Array.from({ length: 8 }, (_, i) => {
    const a = ((-90 + i * 45) * Math.PI) / 180;
    return { n: i, x: C + R * Math.cos(a), y: C + R * Math.sin(a) };
  });
  return (
    <svg viewBox="0 0 150 150" width="146" height="146" role="img" aria-label="Victory score track">
      <circle cx={C} cy={C} r={R + 14} fill="none" stroke="rgba(201,168,106,.25)" strokeDasharray="2 3" />
      {ring.map(({ n, x, y }) => {
        const iWin = mine > n, tWin = theirs > n;
        const fill = iWin ? '#e6b23c' : tWin ? '#7fd4c1' : 'rgba(6,13,26,.6)';
        const txt = iWin ? '#1a1205' : tWin ? '#0d1520' : '#c9a86a';
        return (
          <g key={n}>
            <circle cx={x} cy={y} r={12} fill={fill} stroke="rgba(201,168,106,.55)" />
            <text x={x} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill={txt}>{n}</text>
          </g>
        );
      })}
      <circle cx={C} cy={C} r={22} fill={mine >= 8 || theirs >= 8 ? '#e6b23c' : 'rgba(6,13,26,.7)'} stroke="#e6b23c" strokeWidth="1.5" />
      <text x={C} y={C + 5} textAnchor="middle" fontSize="16" fontWeight="800" fill={mine >= 8 || theirs >= 8 ? '#1a1205' : '#e6b23c'}>8</text>
    </svg>
  );
}

function RuneChip({ r }: { r: RuneOnBoard }) {
  return (
    <span className={`runechip ${r.exhausted ? 'ex' : ''}`} title={`${r.name}${r.exhausted ? ' (exhausted)' : ' (ready)'}`}>
      <span className="dot" style={{ background: DOMAIN_COLORS[r.domain] || '#8fa3ba' }} />
      {r.domain}
    </span>
  );
}

function MatZone({ label, area, children }: { label: string; area: string; children: React.ReactNode }) {
  return (
    <div className={`matzone z-${area}`} data-label={label}>{children}</div>
  );
}

function DeckStack({ count, emblem }: { count: number; emblem?: boolean }) {
  return (
    <div className="deckstack" title={`${count} cards`}>
      <div className="back" /><div className="back" /><div className="back" />
      {emblem && <div className="deck-emblem">◆</div>}
      <div className="count">{count}</div>
    </div>
  );
}

function PlayerHalf({ p, defs, userId, send, isMyTurn, me, bfNames, dragProps, onUnitClick, isTargetable }: {
  p: GamePlayer; defs: Defs; userId: string; send: (m: object) => void; isMyTurn: boolean; me: boolean;
  bfNames: string[]; dragProps?: { onDragStart: (d: { kind: 'move' | 'play'; iid: string }) => void; baseDrop?: Record<string, unknown> };
  onUnitClick?: (u: GameUnit) => void; isTargetable?: (u: GameUnit) => boolean;
}) {
  const legend = p.legendCode ? defs[p.legendCode] : undefined;
  const champ = (p.championZone || [])[0];
  return (
    <div className={`matgrid ${me ? 'me' : 'opp'}`}>
      {me ? (
        <>
          <MatZone label="Hero" area="hero">
            {legend?.imageUrl
              ? <img className="champ-img" src={legend.imageUrl} title={`${p.legendName || ''} (Legend — stays here all game)`} alt={p.legendName || 'legend'} />
              : <div className="empty-slot">PICK A LEGEND</div>}
          </MatZone>
          <MatZone label="Champion" area="champ">
            {champ
              ? <ChampionTile u={champ} def={defs[champ.code]} send={send} bfNames={bfNames} isMyTurn={isMyTurn}
                  draggable={isMyTurn && !champ.exhausted} onDragStart={() => dragProps?.onDragStart?.({ kind: 'play', iid: champ.iid })} />
              : <div className="empty-slot">PICK A CHAMPION</div>}
          </MatZone>
          <MatZone label="Base" area="base">
            <div className="miniunits" {...(dragProps?.baseDrop || {})}>
              {p.base.map((u) => me
                ? <BaseTile key={u.iid} u={u} defs={defs} send={send} bfCount={bfNames.length} isMyTurn={isMyTurn}
                    draggable={isMyTurn && !u.exhausted} onDragStart={() => dragProps?.onDragStart?.({ kind: 'move', iid: u.iid })} />
                : <CardTile key={u.iid} u={u} def={defs[u.code]}
                    onClick={onUnitClick && isTargetable?.(u) ? () => onUnitClick(u) : undefined}
                    highlight={!!isTargetable?.(u)} />)}
              {p.base.length === 0 && <span className="empty-hint">empty</span>}
            </div>
          </MatZone>
          <MatZone label="Main Deck" area="maindeck">
            <div style={{ flex: 1, display: 'flex', alignItems: 'center' }}><DeckStack count={p.mainDeck.length} emblem /></div>
          </MatZone>
          <MatZone label="Rune Deck" area="runedeck">
            <div style={{ flex: 1, display: 'flex', alignItems: 'center' }}><DeckStack count={p.runeDeck.length} /></div>
          </MatZone>
          <MatZone label="Runes" area="runes">
            <div className="runerow">
              {p.runesBoard.map((r) => <RuneChip key={r.iid} r={r} />)}
              {p.runesBoard.length === 0 && <span className="empty-hint">channel 2 runes each turn</span>}
            </div>
          </MatZone>
          <MatZone label="Trash" area="trash">
            <div className="trashstack"><DeckStack count={p.trash.length} /></div>
          </MatZone>
        </>
      ) : (
        <>
          <MatZone label="Trash" area="trash">
            <div className="trashstack"><DeckStack count={p.trash.length} /></div>
          </MatZone>
          <MatZone label="Runes" area="runes">
            <div className="runerow">
              {p.runesBoard.map((r) => <RuneChip key={r.iid} r={r} />)}
              {p.runesBoard.length === 0 && <span className="empty-hint">no runes yet</span>}
            </div>
          </MatZone>
          <MatZone label="Rune Deck" area="runedeck">
            <div style={{ flex: 1, display: 'flex', alignItems: 'center' }}><DeckStack count={p.runeDeck.length} /></div>
          </MatZone>
          <MatZone label="Main Deck" area="maindeck">
            <div style={{ flex: 1, display: 'flex', alignItems: 'center' }}><DeckStack count={p.mainDeck.length} emblem /></div>
          </MatZone>
          <MatZone label="Base" area="base">
            <div className="miniunits">
              {p.base.map((u) => (
                <CardTile key={u.iid} u={u} def={defs[u.code]}
                  onClick={onUnitClick && isTargetable?.(u) ? () => onUnitClick(u) : undefined}
                  highlight={!!isTargetable?.(u)} />))}
              {p.base.length === 0 && <span className="empty-hint">empty</span>}
            </div>
          </MatZone>
          <MatZone label="Champion" area="champ">
            {champ
              ? <div className="tile"><CardTile u={champ} def={defs[champ.code]} /><span className="uname">{champ.name}</span></div>
              : <div className="empty-slot">PICK A CHAMPION</div>}
          </MatZone>
          <MatZone label="Hero" area="hero">
            {legend?.imageUrl
              ? <img className="champ-img" src={legend.imageUrl} title={`${p.legendName || ''} (Legend)`} alt={p.legendName || 'legend'} />
              : <div className="empty-slot">PICK A LEGEND</div>}
          </MatZone>
        </>
      )}
    </div>
  );
}

function GameView({ game, userId, send }: { game: GameState; userId: string; send: (m: object) => void }) {
  const [defs, setDefs] = useState<Defs>({});
  const [targeting, setTargeting] = useState<{ iid: string; spellCode: string } | null>(null);
  const [dragging, setDragging] = useState<{ kind: 'move' | 'play'; iid: string } | null>(null);
  useEffect(() => {
    loadCards().then((cards) => {
      const m: Defs = {};
      for (const c of cards) m[c.code] = c;
      setDefs(m);
    });
  }, []);

  if (game.status === 'gameover') {
    const winner = Object.values(game.players).find((p) => p.userId === game.winnerId);
    return (
      <div className="card" style={{ textAlign: 'center', padding: 40 }}>
        <h2>★ {winner?.name ?? 'Someone'} wins with {winner?.score} points!</h2>
        <p className="note">Restart game for a rematch.</p>
        <div className="chatlog" style={{ textAlign: 'left', marginTop: 12 }}>
          {game.log.map((l, i) => <div key={i}>{l.text}</div>)}
        </div>
      </div>
    );
  }
  if (game.status === 'setup') return <SetupView game={game} userId={userId} send={send} defs={defs} />;

  const me = game.players[userId];
  const opp = Object.values(game.players).filter((p) => p.userId !== userId);
  const isMyTurn = game.status === 'playing' && game.activePlayer === userId && game.phase === 'main';
  const bfNames = game.battlefields.map((b) => b.name);

  const spellDef = targeting ? defs[targeting.spellCode] : undefined;
  const needsBf = !!spellDef?.fx?.some((f) => f.bf);
  const atBf = (u: GameUnit) => game.battlefields.some((b) => b.units.some((x) => x.iid === u.iid));
  const isTargetable = (u: GameUnit) => !!targeting && (!needsBf || atBf(u));
  const onUnitClick = (u: GameUnit) => {
    if (!targeting || !isTargetable(u)) return;
    send({ type: 'game_play', iid: targeting.iid, targetIid: u.iid });
    setTargeting(null);
  };
  const dropOn = (bfIdx: number | null) => ({
    onDragOver: (e: React.DragEvent) => { if (dragging) e.preventDefault(); },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const iid = e.dataTransfer.getData('text/plain');
      if (!iid || !dragging) { setDragging(null); return; }
      if (dragging.kind === 'move') send({ type: 'game_move', iid, bfIdx });
      else send({ type: 'game_play', iid, bfIdx });
      setDragging(null);
    },
  });
  const dragProps = {
    onDragStart: (d: { kind: 'move' | 'play'; iid: string }) => setDragging(d),
    baseDrop: dropOn(null),
  };

  return (
    <div>
      <TurnStrip game={game} userId={userId} />
      {targeting && (
        <div className="card" style={{ padding: '8px 14px', marginBottom: 8, borderColor: 'var(--accent-2)' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span>🎯 Choose a target for <b>{spellDef?.name}</b> — click a highlighted unit{needsBf ? ' at a battlefield' : ''}.</span>
            <button onClick={() => setTargeting(null)}>Cancel</button>
          </div>
        </div>
      )}
      <div className="playmat">
        {opp.map((p) => (
          <div key={p.userId}>
            <div className="handslip" title={`Hand: ${p.hand.length}`}>
              {Array.from({ length: Math.min(p.hand.length, 10) }, (_, i) => <div key={i} className="handback" />)}
              <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 8, alignSelf: 'center' }}>{p.name}'s hand ×{p.hand.length}</span>
            </div>
            <PlayerHalf p={p} defs={defs} userId={userId} send={send} isMyTurn={isMyTurn} me={false}
              bfNames={bfNames} onUnitClick={onUnitClick} isTargetable={isTargetable} />
          </div>
        ))}
        <div className="bfstrip">
          {game.battlefields[0] && (
            <Battlefield idx={0} bf={game.battlefields[0]} userId={userId} send={send} isMyTurn={isMyTurn} defs={defs}
              controllerName={game.battlefields[0].controllerId ? game.players[game.battlefields[0].controllerId]?.name : null}
              onUnitClick={onUnitClick} isTargetable={isTargetable}
              onDragStart={(d) => setDragging(d)} drop={dragging ? dropOn(0) : undefined} dragging={!!dragging} />
          )}
          <div className="wheelbox"><ScoreWheel game={game} userId={userId} /></div>
          {game.battlefields[1] && (
            <Battlefield idx={1} bf={game.battlefields[1]} userId={userId} send={send} isMyTurn={isMyTurn} defs={defs}
              controllerName={game.battlefields[1].controllerId ? game.players[game.battlefields[1].controllerId]?.name : null}
              onUnitClick={onUnitClick} isTargetable={isTargetable}
              onDragStart={(d) => setDragging(d)} drop={dragging ? dropOn(1) : undefined} dragging={!!dragging} />
          )}
        </div>
        {me && <PlayerHalf p={me} defs={defs} userId={userId} send={send} isMyTurn={isMyTurn} me
          bfNames={bfNames} dragProps={dragProps} onUnitClick={onUnitClick} isTargetable={isTargetable} />}
      </div>
      {me && (
        <div>
          <div className="zonehead">My hand ({me.hand.length}) — drag a unit to the board, or click for options</div>
          <div className="handrow">
            {me.hand.map((u) => (
              <HandTile key={u.iid} u={u} def={defs[u.code]} send={send} bfNames={bfNames} isMyTurn={isMyTurn}
                onStartTarget={(iid, def) => setTargeting({ iid, spellCode: def.code })}
                onDragStart={() => setDragging({ kind: 'play', iid: u.iid })} />
            ))}
            {me.hand.length === 0 && <span className="empty-hint">No cards in hand.</span>}
          </div>
        </div>
      )}
      <p className="rulesnote">
        Rules implemented: 6-phase turns, hold/conquer scoring (first to {VICTORY_SCORE}), rune Energy/Power auto-pay,
        unit movement, showdowns, combat with Assault/Tank/Shield, Hunt XP, {43} castable spells (damage, kill, buffs,
        Shield, Stun, bounce, draw, XP) and gear placement. Legend abilities come next.
      </p>
    </div>
  );
}

function SetupView({ game, userId, send, defs }: { game: GameState; userId: string; send: (m: object) => void; defs: Defs }) {
  const me = game.players[userId];
  const [legends, setLegends] = useState<CardRow[]>([]);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => { loadCards().then((c) => setLegends(c.filter((x) => x.type === 'Legend'))); }, []);
  const matches = legends.filter((l) => (l.fullName || l.name).toLowerCase().includes(q.toLowerCase())).slice(0, 8);

  if (!me) return <p className="note">You are not part of this game.</p>;
  return (
    <div className="board">
      <div className="card">
        <h3>Setup — {me.name}</h3>
        {!me.legendCode && (
          <>
            <p className="note">Pick your Champion Legend (rule 111 — it stays in your Legend Zone all game).</p>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search legends…" style={{ marginBottom: 8 }} />
            <div className="handrow">
              {matches.map((l) => (
                <div key={l.code} className="tile" style={{ cursor: 'pointer' }} onClick={() => send({ type: 'game_legend', code: l.code })}>
                  <div className="tile-imgwrap">
                    <img className="tile-img" src={l.imageUrl || placeholderFor(l)} alt={l.name}
                      onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(l); }} />
                  </div>
                  <span className="uname">{l.name}</span>
                </div>
              ))}
            </div>
          </>
        )}
        {me.legendCode && (
          <div className="row">
            {defs[me.legendCode]?.imageUrl
              ? <img src={defs[me.legendCode].imageUrl} alt={me.legendName || ''} style={{ width: 56, height: 56, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border)' }} />
              : null}
            <div><b>Legend:</b> {me.legendName} <span className="badge">locked in</span></div>
          </div>
        )}
        {me.legendCode && !(me.championZone || []).length && (
          <>
            <p className="note" style={{ marginTop: 12 }}>Now pick your chosen champion (rule 112 — it leaves your Main Deck and sits face-up in your Champion Zone; you can play it from there later).</p>
            <div className="handrow">
              {me.mainDeck.filter((u) => (defs[u.code]?.type || 'Unit') === 'Unit').map((u) => (
                <div key={u.iid} className="tile" style={{ cursor: 'pointer' }} onClick={() => send({ type: 'game_champion', code: u.code })}>
                  <div className="tile-imgwrap">
                    <img className="tile-img" src={u.imageUrl || placeholderFor(u)} title={u.name} alt={u.name}
                      onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(u); }} />
                  </div>
                  <span className="uname">{u.name}</span>
                </div>
              ))}
            </div>
          </>
        )}
        {(me.championZone || []).length > 0 && (
          <p><b>Champion:</b> {me.championZone[0].name} <span className="badge">in your Champion Zone</span></p>
        )}
        <p className="note" style={{ marginTop: 12 }}>
          Battlefields for this game (one per player, chosen at random from three offered — rule 114):
          {game.battlefields.map((b) => ` ${b.name}`).join(' · ')}
        </p>
      </div>
      <div className="card">
        <h3>Opening hand — mulligan up to two (rule 118)</h3>
        <div className="handrow">
          {me.hand.map((u) => (
            <div key={u.iid} className="tile" style={{ cursor: 'pointer' }}
              onClick={() => setPicked((p) => p.includes(u.iid) ? p.filter((x) => x !== u.iid) : p.length < 2 ? [...p, u.iid] : p)}>
              <div className="tile-imgwrap">
                <img className="tile-img" style={picked.includes(u.iid) ? { outline: '2px solid var(--danger)' } : {}}
                  src={u.imageUrl || placeholderFor(u)} title={u.name} alt={u.name}
                  onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(u); }} />
              </div>
              <span className="uname">{u.name}</span>
            </div>
          ))}
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button disabled={picked.length === 0 || me.mulliganTaken}
            onClick={() => { send({ type: 'game_mulligan', iids: picked }); setPicked([]); }}>
            Replace {picked.length} card{picked.length === 1 ? '' : 's'}
          </button>
          <button className="primary" disabled={me.ready} onClick={() => send({ type: 'game_ready' })}>
            {me.ready ? 'Waiting for opponent…' : 'Ready up'}
          </button>
        </div>
        <p className="note">
          {Object.values(game.players).map((p) => `${p.name}: ${p.ready ? 'ready' : 'not ready'}`).join(' · ')}
        </p>
      </div>
      <div className="card" style={{ padding: 12 }}>
        <h3 style={{ marginTop: 0 }}>Setup log</h3>
        <div className="chatlog">{game.log.map((l, i) => <div key={i}>{l.text}</div>)}</div>
      </div>
    </div>
  );
}

function Battlefield({ idx, bf, userId, send, isMyTurn, defs, controllerName, onUnitClick, isTargetable, onDragStart, drop, dragging }: {
  idx: number; bf: Battlefield; userId: string; send: (m: object) => void; isMyTurn: boolean; defs: Defs; controllerName: string | null;
  onUnitClick?: (u: GameUnit) => void; isTargetable?: (u: GameUnit) => boolean;
  onDragStart?: (d: { kind: 'move' | 'play'; iid: string }) => void;
  drop?: Record<string, unknown>; dragging?: boolean;
}) {
  const mine = bf.controllerId === userId;
  const theirs = !!bf.controllerId && !mine;
  return (
    <div className={`bf ${mine ? 'mine' : ''} ${theirs ? 'theirs' : ''}`}
      {...(drop || {})}
      style={drop && dragging ? { outline: '2px dashed var(--accent-2)' } : undefined}>
      <div className="bf-banner" style={bf.imageUrl ? { backgroundImage: `url(${bf.imageUrl})` } : {}}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <div className="bf-name">{bf.name}</div>
            <div className="bf-ctrl">
              {controllerName ? <>controlled by <span className="who">{controllerName}</span>{mine ? ' (you)' : ''}</> : <span className="free">uncontrolled — first unit here takes it</span>}
            </div>
          </div>
          <span className="badge">Battlefield {idx + 1}</span>
        </div>
      </div>
      <div className="bf-units">
        {bf.units.map((u) => (
          <div key={u.iid} className="tile">
            <div draggable={u.ownerId === userId && isMyTurn && !u.exhausted}
              onDragStart={(e) => { e.dataTransfer.setData('text/plain', u.iid); onDragStart?.({ kind: 'move', iid: u.iid }); }}>
              <CardTile u={u} def={defs[u.code]}
                onClick={onUnitClick && isTargetable?.(u) ? () => onUnitClick(u) : undefined}
                highlight={!!isTargetable?.(u)} />
            </div>
            <span className="uname">{u.name}</span>
            {u.ownerId === userId && isMyTurn && !u.exhausted && (
              <div className="tilebtns">
                <button onClick={() => send({ type: 'game_move', iid: u.iid, bfIdx: null })}>→ Home</button>
              </div>
            )}
          </div>
        ))}
        {bf.units.length === 0 && <span className="empty-hint">Empty — a unit arriving here triggers a showdown to take control.</span>}
      </div>
    </div>
  );
}

function CardTile({ u, def, onClick, highlight, grayed }: { u: GameUnit; def?: CardRow; onClick?: () => void; highlight?: boolean; grayed?: boolean }) {
  const cls = `tile-img ${u.exhausted ? 'ex' : ''}`.trim();
  return (
    <div className="tile-imgwrap" style={onClick ? { cursor: 'pointer' } : undefined} onClick={onClick}>
      <img className={cls}
        style={highlight ? { outline: '2px solid var(--accent-2)' } : grayed ? { opacity: 0.4 } : undefined}
        src={u.imageUrl || placeholderFor(u)}
        title={`${u.name}${u.exhausted ? ' — exhausted' : ''}${u.stunned ? ' — stunned' : ''}${def ? ` · ${def.energy ?? '?'}⚡ / ${def.might ?? '?'} might${def.kw && Object.keys(def.kw).length ? ' · ' + Object.keys(def.kw).join(', ') : ''}${def.ability ? ' — ' + def.ability.slice(0, 140) : ''}` : ''}`}
        alt={u.name}
        onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(u); }} />
      {def && def.energy != null && <span className="stat energy" title="Energy cost">{def.energy}</span>}
      {def && def.might != null && <span className="stat might" title="Might">{def.might}</span>}
      {u.damage > 0 && <span className="stat dmg" title="Damage marked">{u.damage}</span>}
      {u.buffT > 0 && <span className="stat buff" title="+Might this turn">+{u.buffT}</span>}
    </div>
  );
}

function ChampionTile({ u, def, send, bfNames, isMyTurn, draggable, onDragStart }: {
  u: GameUnit; def?: CardRow; send: (m: object) => void; bfNames: string[]; isMyTurn: boolean; draggable?: boolean; onDragStart?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="handtile">
      <div className="tile-imgwrap" style={{ cursor: isMyTurn ? 'pointer' : 'default' }}
        draggable={!!draggable} onDragStart={(e) => { e.dataTransfer.setData('text/plain', u.iid); onDragStart?.(); }}
        onClick={() => setOpen(!open)}>
        <img className={`tile-img ${u.exhausted ? 'ex' : ''}`} src={u.imageUrl || placeholderFor(u)}
          title={def ? `${def.fullName || def.name} (your chosen champion — play it from here later)` : u.name} alt={u.name}
          onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(u); }} />
        {def && def.energy != null && <span className="stat energy">{def.energy}</span>}
        {def && def.type === 'Unit' && def.might != null && <span className="stat might">{def.might}</span>}
      </div>
      <span className="uname">{u.name}</span>
      {open && isMyTurn && !u.exhausted && (
        <div className="menu">
          <button onClick={() => { send({ type: 'game_play', iid: u.iid, bfIdx: null }); setOpen(false); }}>→ My base</button>
          {bfNames.map((n, i) => (
            <button key={i} onClick={() => { send({ type: 'game_play', iid: u.iid, bfIdx: i }); setOpen(false); }}>→ {n.length > 14 ? `BF${i + 1}` : n}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function BaseTile({ u, defs, send, bfCount, isMyTurn, draggable, onDragStart }: {
  u: GameUnit; defs: Defs; send: (m: object) => void; bfCount: number; isMyTurn: boolean; draggable?: boolean; onDragStart?: () => void;
}) {
  return (
    <div className="tile" draggable={!!draggable}
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', u.iid); onDragStart?.(); }}>
      <CardTile u={u} def={defs[u.code]} />
      <span className="uname">{u.name}</span>
      {isMyTurn && !u.exhausted && bfCount > 0 && (
        <div className="tilebtns">
          {Array.from({ length: bfCount }, (_, i) => (
            <button key={i} onClick={() => send({ type: 'game_move', iid: u.iid, bfIdx: i })}>→ BF{i + 1}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function HandTile({ u, def, send, bfNames, isMyTurn, onStartTarget, onDragStart }: {
  u: GameUnit; def?: CardRow; send: (m: object) => void; bfNames: string[]; isMyTurn: boolean;
  onStartTarget?: (iid: string, def: CardRow) => void; onDragStart?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const isUnit = def?.type === 'Unit';
  const powerLabel = def?.power ? ` + ${def.power} ${def.domains.filter((d) => d !== 'Colorless').join('/') || 'Power'}` : '';
  const cost = def ? `${def.energy ?? 0} energy${powerLabel}` : '';
  const castable = def?.type === 'Spell' && !!def.fx?.length;
  return (
    <div className="handtile"
      draggable={!!(isMyTurn && isUnit)}
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', u.iid); onDragStart?.(); }}>
      <div className="tile-imgwrap" style={{ cursor: isMyTurn ? 'pointer' : 'default' }} onClick={() => setOpen(!open)}>
        <img className={`tile-img ${u.exhausted ? 'ex' : ''}`} src={u.imageUrl || placeholderFor(u)}
          title={def ? `${def.fullName || def.name}${def.type !== 'Unit' ? ` (${def.type})` : ''} · cost ${cost}${def.ability ? ' — ' + def.ability.slice(0, 160) : ''}` : u.name} alt={u.name}
          onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(u); }} />
        {def && def.energy != null && <span className="stat energy">{def.energy}</span>}
        {def && def.type === 'Unit' && def.might != null && <span className="stat might">{def.might}</span>}
      </div>
      <span className="uname">{u.name}</span>
      <span className="typechip">{def?.type || ''}{cost ? ` · ${cost}` : ''}</span>
      {open && isMyTurn && (
        <div className="menu">
          {isUnit && <>
            <button onClick={() => { send({ type: 'game_play', iid: u.iid, bfIdx: null }); setOpen(false); }}>→ My base</button>
            {bfNames.map((n, i) => (
              <button key={i} onClick={() => { send({ type: 'game_play', iid: u.iid, bfIdx: i }); setOpen(false); }}>→ {n.length > 14 ? `BF${i + 1}` : n}</button>
            ))}
          </>}
          {castable && (
            def.target
              ? <button onClick={() => { setOpen(false); onStartTarget?.(u.iid, def); }}>Cast → pick target</button>
              : <button onClick={() => { send({ type: 'game_play', iid: u.iid, bfIdx: null }); setOpen(false); }}>Cast</button>
          )}
          {def && !isUnit && !castable && <span className="note" style={{ fontSize: 9 }}>effect not implemented</span>}
        </div>
      )}
    </div>
  );
}

// ---- legacy tabletop zone UI (used when no game is running) ----
function PlayerPanel({ p, isMe, send }: { p: PlayerState; isMe?: boolean; send: (m: object) => void }) {
  return (
    <div className="card playerpanel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3>{p.name}{isMe ? ' (you)' : ''} {!p.online && <span className="badge">away</span>}</h3>
        {isMe && (
          <div className="row">
            <button onClick={() => send({ type: 'draw_cards', n: 1 })}>Draw 1</button>
            <button onClick={() => send({ type: 'draw_cards', n: 5 })}>Draw 5</button>
            <button onClick={() => send({ type: 'mulligan' })}>Mulligan hand → deck</button>
            <button onClick={() => send({ type: 'create_token', name: 'Token', count: 1 })}>+ Token</button>
          </div>
        )}
      </div>
      <div className="zone-row">
        {ZONES.map((z) => (
          <ZoneBox key={z} zone={z} cards={p[z].cards} isMe={isMe} send={send} />
        ))}
      </div>
    </div>
  );
}

function ZoneBox({ zone, cards, isMe, send }: { zone: ZoneName; cards: CardInstance[]; isMe?: boolean; send: (m: object) => void }) {
  const [collapsed, setCollapsed] = useState(zone === 'deck' || zone === 'resources' || zone === 'legend');
  const visible = collapsed ? cards.slice(0, 6) : cards;
  return (
    <div className="zone">
      <h4>
        {ZONE_LABELS[zone]} <span className="count">({cards.length})</span>
        <button style={{ float: 'right', padding: '0 8px', fontSize: 11 }} onClick={() => setCollapsed(!collapsed)}>{collapsed ? 'show' : 'hide'}</button>
      </h4>
      <div className="cards">
        {visible.map((c) => (
          <img
            key={c.iid}
            className={`cardimg ${zone !== 'battlefield' ? 'small' : ''} ${c.faceDown ? 'facedown' : ''}`}
            src={c.faceDown ? '' : (c.imageUrl || placeholderFor(c))}
            title={`${c.name}${c.faceDown ? ' (face down)' : ''}`}
            alt={c.name}
            onClick={() => isMe && send({ type: 'toggle_facedown', zone, iid: c.iid })}
            onDoubleClick={() => isMe && zone !== 'deck' && send({ type: 'move_card', iid: c.iid, from: zone, to: 'battlefield' })}
            onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(c); }}
          />
        ))}
      </div>
    </div>
  );
}

const placeholderFor = (c: { name: string }): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='48' height='67'><rect width='100%' height='100%' fill='%2318273a' rx='4'/><text x='4' y='30' fill='%23e8eef6' font-size='7' font-family='sans-serif'>${c.name.slice(0, 12)}</text></svg>`)}`;
