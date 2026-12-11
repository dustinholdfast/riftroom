import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User, Deck, DeckCard } from './api';
import { api, roomWsUrl } from './api';

// Room state mirrors the DO's RoomState.
interface CardInstance { iid: string; code: string; name: string; imageUrl?: string; faceDown?: boolean }
interface Zone { cards: CardInstance[] }
interface PlayerState { id: string; name: string; online: boolean; deck: Zone; hand: Zone; battlefield: Zone; trash: Zone; resources: Zone; legend: Zone }
interface RoomState { code: string; createdAt: number; hostId: string; players: Record<string, PlayerState>; spectators: { id: string; name: string }[]; log: { t: number; text: string }[]; chat: { t: number; from: string; text: string }[] }
type ZoneName = 'deck' | 'hand' | 'battlefield' | 'trash' | 'resources' | 'legend';
const ZONES: ZoneName[] = ['deck', 'hand', 'battlefield', 'trash', 'resources', 'legend'];
const ZONE_LABELS: Record<ZoneName, string> = { deck: 'Deck', hand: 'Hand', battlefield: 'Battlefield', trash: 'Trash', resources: 'Resources', legend: 'Legend' };

export function RoomView({ code, user }: { code: string; user: User }) {
  const [state, setState] = useState<RoomState | null>(null);
  const [connected, setConnected] = useState(false);
  const [chatText, setChatText] = useState('');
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
          if (msg.type === 'state') setState(msg.state);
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
          <span className={`badge ${connected ? '' : ''}`}>{connected ? '● connected' : '○ reconnecting…'}</span>
        </div>
        <div className="row">
          <button onClick={() => send({ type: 'roll', sides: 6 })}>Roll d6</button>
          <button onClick={() => send({ type: 'shuffle_zone', zone: 'deck' })}>Shuffle deck</button>
          <button onClick={() => send({ type: 'reset_board' })}>Reset my board</button>
        </div>
      </div>

      <div className="room-grid">
        <div>
          {me && <PlayerPanel p={me} isMe send={send} />}
          {others.map((p) => <PlayerPanel key={p.id} p={p} send={send} />)}
        </div>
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
      </div>
    </div>
  );
}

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

const placeholderFor = (c: CardInstance): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='48' height='67'><rect width='100%' height='100%' fill='%2318273a' rx='4'/><text x='4' y='30' fill='%23e8eef6' font-size='7' font-family='sans-serif'>${c.name.slice(0, 12)}</text></svg>`)}`;
