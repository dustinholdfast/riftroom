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
interface GameUnit { iid: string; code: string; name: string; imageUrl?: string; ownerId: string; damage: number; exhausted: boolean; stunned: boolean }
interface RuneOnBoard { iid: string; code: string; name: string; domain: string; exhausted: boolean }
interface GamePlayer { userId: string; name: string; legendCode: string | null; legendName: string | null; base: GameUnit[]; mainDeck: GameUnit[]; hand: GameUnit[]; trash: GameUnit[]; runeDeck: { code: string; name: string; domain: string }[]; runesBoard: RuneOnBoard[]; score: number; xp: number; ready: boolean; mulliganTaken: boolean; firstTurnDone: boolean }
interface Battlefield { code: string; name: string; imageUrl?: string; controllerId: string | null; units: GameUnit[] }
interface GameState { status: 'setup' | 'playing' | 'gameover'; phase: string; turn: number; activePlayer: string; firstPlayerId: string; winnerId: string | null; battlefields: Battlefield[]; players: Record<string, GamePlayer>; log: { t: number; text: string }[] }
interface CardRow { code: string; name: string; subtitle?: string; fullName?: string; set?: string; type: string; energy: number | null; power: number | null; might: number | null; domains: string[]; kw?: Record<string, unknown>; imageUrl?: string }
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
          <SidePanel state={state} chatText={chatText} setChatText={setChatText} send={send} />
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

function SidePanel({ state, chatText, setChatText, send }: { state: RoomState; chatText: string; setChatText: (s: string) => void; send: (m: object) => void }) {
  return (
    <div>
      <div className="card" style={{ padding: 12 }}>
        <h3 style={{ marginTop: 0 }}>Chat &amp; log</h3>
        <div className="chatlog">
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

function ScoreBar({ game, userId }: { game: GameState; userId: string }) {
  return (
    <div className="scorebar">
      <div className="turnbox">
        <b>Turn {game.turn}</b> · <span className="phase">{PHASE_LABEL[game.phase] || game.phase}</span>
      </div>
      <div className="row" style={{ gap: 18 }}>
        {Object.values(game.players).map((p) => (
          <div key={p.userId} className="scoreline" style={{ opacity: game.activePlayer === p.userId ? 1 : 0.55 }}>
            <span className="pname">{p.name}{p.userId === userId ? ' (you)' : ''}</span>
            <span className="pips">
              {Array.from({ length: VICTORY_SCORE }, (_, i) => (
                <span key={i} className={`pip ${i < p.score ? 'on' : ''}`} />
              ))}
            </span>
            <span className="xp-chip">{p.xp} XP</span>
          </div>
        ))}
      </div>
      <span className="note">First to {VICTORY_SCORE}</span>
    </div>
  );
}

function PlayerMat({ p, defs, isMe, active }: { p: GamePlayer; defs: Defs; isMe?: boolean; active?: boolean }) {
  const legend = p.legendCode ? defs[p.legendCode] : undefined;
  const ready = p.runesBoard.filter((r) => !r.exhausted).length;
  const ex = p.runesBoard.length - ready;
  return (
    <div className={`mat ${isMe ? 'me' : ''}`} style={active ? { boxShadow: '0 0 0 1px var(--accent-2)' } : {}}>
      {legend?.imageUrl
        ? <img className="legend-img" src={legend.imageUrl} title={`${p.legendName || ''} (Legend)`} alt={p.legendName || 'legend'} />
        : <div className="legend-img" />}
      <div className="mat-info">
        <div className="mat-name">{p.name}{isMe ? ' (you)' : ''} {active && <span className="badge">acting</span>}</div>
        <div className="legend-name">{p.legendName || 'no legend chosen'}</div>
        <div className="mat-stats">
          <span>Deck {p.mainDeck.length}</span><span>Trash {p.trash.length}</span><span>Base {p.base.length}</span>
        </div>
      </div>
      <div className="runes">
        <div className="runerow" style={{ justifyContent: 'flex-end' }}>
          {p.runesBoard.map((r) => <RuneChip key={r.iid} r={r} />)}
        </div>
        <div style={{ fontSize: 11, color: 'var(--muted)' }}>runes: {ready} ready / {ex} exhausted</div>
      </div>
      {!isMe && (
        <div className="handbacks" title={`Hand: ${p.hand.length}`}>
          {Array.from({ length: Math.min(p.hand.length, 8) }, (_, i) => <div key={i} className="handback" />)}
          <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 6, alignSelf: 'center' }}>×{p.hand.length}</span>
        </div>
      )}
    </div>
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

function GameView({ game, userId, send }: { game: GameState; userId: string; send: (m: object) => void }) {
  const [defs, setDefs] = useState<Defs>({});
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
  return (
    <div className="board">
      <ScoreBar game={game} userId={userId} />
      {opp.map((p) => <PlayerMat key={p.userId} p={p} defs={defs} active={game.activePlayer === p.userId} />)}

      {game.battlefields.map((bf, i) => (
        <Battlefield key={bf.code + i} idx={i} bf={bf} userId={userId} send={send} isMyTurn={isMyTurn} defs={defs}
          controllerName={bf.controllerId ? game.players[bf.controllerId]?.name : null} />
      ))}

      {me && (
        <>
          <PlayerMat p={me} defs={defs} isMe active={game.activePlayer === me.userId} />
          <div>
            <div className="zonehead">My base — units waiting to deploy ({me.base.length})</div>
            <div className="handrow">
              {me.base.map((u) => (
                <BaseTile key={u.iid} u={u} defs={defs} send={send} bfCount={game.battlefields.length} isMyTurn={isMyTurn} />
              ))}
              {me.base.length === 0 && <span className="empty-hint">No units at base.</span>}
            </div>
          </div>
          <div>
            <div className="zonehead">My hand ({me.hand.length})</div>
            <div className="handrow">
              {me.hand.map((u) => (
                <HandTile key={u.iid} u={u} def={defs[u.code]} send={send} bfNames={bfNames} isMyTurn={isMyTurn} />
              ))}
              {me.hand.length === 0 && <span className="empty-hint">No cards in hand.</span>}
            </div>
          </div>
        </>
      )}
      <p className="rulesnote">
        Rules implemented: 6-phase turns, hold/conquer scoring (first to {VICTORY_SCORE}), rune Energy/Power auto-pay,
        unit movement, showdowns, combat with Assault/Tank/Shield, Hunt XP. Spells &amp; gear effects come next.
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

function Battlefield({ idx, bf, userId, send, isMyTurn, defs, controllerName }: {
  idx: number; bf: Battlefield; userId: string; send: (m: object) => void; isMyTurn: boolean; defs: Defs; controllerName: string | null;
}) {
  const mine = bf.controllerId === userId;
  const theirs = !!bf.controllerId && !mine;
  return (
    <div className={`bf ${mine ? 'mine' : ''} ${theirs ? 'theirs' : ''}`}>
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
            <CardTile u={u} def={defs[u.code]} />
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

function CardTile({ u, def }: { u: GameUnit; def?: CardRow }) {
  const cls = `tile-img ${u.exhausted ? 'ex' : ''}`.trim();
  return (
    <div className="tile-imgwrap">
      <img className={cls}
        src={u.imageUrl || placeholderFor(u)}
        title={`${u.name}${u.exhausted ? ' — exhausted' : ''}${u.stunned ? ' — stunned' : ''}${def ? ` · ${def.energy ?? '?'}⚡ / ${def.might ?? '?'} might${def.kw && Object.keys(def.kw).length ? ' · ' + Object.keys(def.kw).join(', ') : ''}` : ''}`}
        alt={u.name}
        onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(u); }} />
      {def && def.energy != null && <span className="stat energy" title="Energy cost">{def.energy}</span>}
      {def && def.might != null && <span className="stat might" title="Might">{def.might}</span>}
      {u.damage > 0 && <span className="stat dmg" title="Damage marked">{u.damage}</span>}
    </div>
  );
}

function BaseTile({ u, defs, send, bfCount, isMyTurn }: { u: GameUnit; defs: Defs; send: (m: object) => void; bfCount: number; isMyTurn: boolean }) {
  return (
    <div className="tile">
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

function HandTile({ u, def, send, bfNames, isMyTurn }: { u: GameUnit; def?: CardRow; send: (m: object) => void; bfNames: string[]; isMyTurn: boolean }) {
  const [open, setOpen] = useState(false);
  const isUnit = def?.type === 'Unit';
  const powerLabel = def?.power ? ` + ${def.power} ${def.domains.filter((d) => d !== 'Colorless').join('/') || 'Power'}` : '';
  const cost = def ? `${def.energy ?? 0} energy${powerLabel}` : '';
  return (
    <div className="handtile">
      <div className="tile-imgwrap" style={{ cursor: isMyTurn ? 'pointer' : 'default' }} onClick={() => setOpen(!open)}>
        <img className={`tile-img ${u.exhausted ? 'ex' : ''}`} src={u.imageUrl || placeholderFor(u)}
          title={def ? `${def.fullName || def.name}${def.type !== 'Unit' ? ` (${def.type})` : ''} · cost ${cost}` : u.name} alt={u.name}
          onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(u); }} />
        {def && def.energy != null && <span className="stat energy">{def.energy}</span>}
        {def && def.type === 'Unit' && def.might != null && <span className="stat might">{def.might}</span>}
      </div>
      <span className="uname">{u.name}</span>
      <span className="typechip">{def?.type || ''}{cost ? ` · ${cost}` : ''}</span>
      {open && isMyTurn && (
        <div className="menu">
          <button onClick={() => { send({ type: 'game_play', iid: u.iid, bfIdx: null }); setOpen(false); }}>→ My base</button>
          {bfNames.map((n, i) => (
            <button key={i} onClick={() => { send({ type: 'game_play', iid: u.iid, bfIdx: i }); setOpen(false); }}>→ {n.length > 14 ? `BF${i + 1}` : n}</button>
          ))}
          {!isUnit && <span className="note" style={{ fontSize: 9 }}>spells soon</span>}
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
