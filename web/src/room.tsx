import {EquipmentTable,useEquipment} from './Equipment';
import {canCross} from '../../src/combat';
import type {Deadline} from '../../src/worker/clock';
import {Hand} from './Hand';
import {combat,might,isFighter} from '../../src/combat';
import {canTarget,MatchBar,Result,Aim,useTableFeedback,useTableSettings} from './Match';
import {Cast,Pending} from './Choices';
import {rules} from '../../src/advanced';

import {useInspection} from './Inspection';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User, Deck, DeckCard } from './api';
import { api, roomWsUrl } from './api';
import {remember,rivals} from './Directory';
import {applyEffects} from '../../src/spells';
import {eligible,legendChampion,cardSearch} from '../../src/validation';
import {TableTools, type ToolState, History} from './TableTools';

// ---- Room/tabletop state (freeform mode) ----
interface CardInstance { iid: string; code: string; name: string; imageUrl?: string; faceDown?: boolean }
interface Zone { cards: CardInstance[] }
interface PlayerState { id: string; name: string; online: boolean; isBot?: boolean; botLevel?: string; deck: Zone; hand: Zone; battlefield: Zone; trash: Zone; resources: Zone; legend: Zone }
interface RoomState { mode?:string; publicRoom?:boolean; code: string; createdAt: number; hostId: string; players: Record<string, PlayerState>; spectators: { id: string; name: string }[]; log: { t: number; text: string }[]; chat: { t: number; from: string; text: string }[] }
type ZoneName = 'deck' | 'hand' | 'battlefield' | 'trash' | 'resources' | 'legend';
const ZONES: ZoneName[] = ['deck', 'hand', 'battlefield', 'trash', 'resources', 'legend'];
const ZONE_LABELS: Record<ZoneName, string> = { deck: 'Deck', hand: 'Hand', battlefield: 'Battlefield', trash: 'Trash', resources: 'Resources', legend: 'Legend' };

// ---- Game state (rules engine mirror of src/worker/game.ts) ----
interface GameUnit { attached?:string;equipmentMight?:number;equipment?:string[]; ganking?:boolean;temporary?:boolean; buff?:boolean;bonus?:number;tokenMight?:number;empowered?:boolean; iid: string; code: string; name: string; imageUrl?: string; ownerId: string; damage: number; exhausted: boolean; stunned: boolean; buffT: number; shieldT: number; mightSetT?: number; preventT?: number; tankT: boolean; assaultT: number; cantMove: boolean }
interface RuneOnBoard { iid: string; code: string; name: string; domain: string; exhausted: boolean }
interface GamePlayer { preferredChampion?:string; played?:number; userId: string; name: string; legendCode: string | null; legendName: string | null; legendExhausted: boolean; base: GameUnit[]; mainDeck: GameUnit[]; hand: GameUnit[]; trash: GameUnit[]; banished?:GameUnit[]; championZone: GameUnit[]; runeDeck: { code: string; name: string; domain: string }[]; runesBoard: RuneOnBoard[]; score: number; xp: number; ready: boolean; mulliganTaken: boolean; firstTurnDone: boolean }
interface Battlefield { code: string; name: string; imageUrl?: string; controllerId: string | null; units: GameUnit[] }
interface ChainItem { equipIid?:string; id: string; code: string; name: string; ownerId: string; fx?: unknown[]; targetIid?: string }
interface Showdown { bfIdx: number; starterId: string; focusId: string; passed: number }
export interface GameState { impacts?:{id:string;iid:string;name:string;delta:number}[]; decisions?:{key:string;who:string;prompt:string;options:{id:string;label:string}[];count:number}[]; status: 'setup' | 'playing' | 'gameover'; phase: string; turn: number; activePlayer: string; firstPlayerId: string; winnerId: string | null; battlefields: Battlefield[]; players: Record<string, GamePlayer>; log: { t: number; text: string }[]; chain: ChainItem[]; showdown: Showdown | null; awaiting: string[] }
interface CardRow { code: string; name: string; subtitle?: string; fullName?: string; set?: string; type: string; energy: number | null; power: number | null; might: number | null; domains: string[]; kw?: Record<string, unknown>;    fx?: { k: string; n?: number; bf?: boolean; dom?: string | null; scope?: string; minPower?: number; condSpell?: boolean; gear?: boolean; cantMove?: boolean; maxMight?: number; might?: number; nFromMight?: boolean }[]; needUnit?: boolean; unitScope?: string; needBf?: boolean; addCost?: boolean;  act?: { energy: number; exhaust: boolean; fx?: { k: string; n?: number; bf?: boolean }[]; needUnit?: boolean; unitScope?: string }; ability?: string; imageUrl?: string }
export type Defs = Record<string, CardRow>;
let cardsCache: CardRow[] | null = null;
async function loadCards(): Promise<CardRow[]> {
  if (!cardsCache) cardsCache = applyEffects(await (await fetch('/cards.json')).json() as CardRow[]);
  return cardsCache as CardRow[];
}
const DOMAIN_COLORS: Record<string, string> = {
  Calm: '#5aa2e8', Fury: '#d9604f', Body: '#7fb069', Mind: '#9b7ede',
  Order: '#e0a63c', Chaos: '#d16ba5', Colorless: '#8fa3ba',
};

function MatchClock({deadline,name}:{deadline:Deadline;name:string}){
  const [now,tick]=useState(Date.now);
  useEffect(()=>{const t=window.setInterval(()=>tick(Date.now()),1000);return()=>clearInterval(t)},[]);
  const left=Math.max(0,Math.ceil((deadline.until-now)/1000));
  return <div className="match-clock" data-urgent={left<=30} role="timer">
    <b>{Math.floor(left/60)}:{String(left%60).padStart(2,'0')}</b>
    {name} · {deadline.reason==='away'?'Reconnect before time runs out':'Time left to act'} · {deadline.turn===0?"Timeout cancels setup":"Timeout forfeits the match"}
  </div>
}

export function RoomView({ code, user }: { code: string; user: User }) {
  const [state, setState] = useState<RoomState | null>(null);
  const settings=useTableSettings();
  const [wide,setWide]=useState(false);
  const [game, setGame] = useState<GameState | null>(null);
  const [connected, setConnected] = useState(false);
  const [clock,setClock]=useState<Deadline|null>(null);
  const [closed,setClosed] = useState(false);
  const [retry,setRetry]=useState(0);
  const [tools,setTools]=useState<ToolState>({ready:[]});
  const [inspect,setInspect]=useState(false);
  const [catalog,setCatalog]=useState<CardRow[]>([]);
  useEffect(()=>{loadCards().then(setCatalog).catch(()=>setCatalog([]))},[]);
  const {active:image,events,panel}=useInspection(catalog,inspect,()=>setInspect(false));
  const [revision,refresh]=useState(0);
  const failures=useRef(0);
  const [invite,setInvite] = useState('');
  const [presence,setPresence]=useState<Record<string,boolean>>({});
  const link=location.origin+'/#room/'+code;
  useEffect(()=>{
    if(!connected || !state?.publicRoom || state.hostId!==user.id)return;
    const timer=window.setInterval(()=>send({type:'listing_refresh'}),30000);
    return ()=>clearInterval(timer);
  },[connected,state?.publicRoom,state?.hostId,user.id]);
  const [chatText, setChatText] = useState('');
  const [botLevel, setBotLevel] = useState<'easy' | 'normal' | 'hard'>('normal');
  const [error, setError] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const sideboardRef = useRef<DeckCard[]>([]);
  const deckRef = useRef<DeckCard[] | null>(null);

  const send = useCallback((msg: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) wsRef.current.send(JSON.stringify(msg));
  }, []);

  useEffect(() => {
    let cancelled = false;
    let ws: WebSocket | null = null;
    let timer:number;
    const reconnect=()=>{
      if(cancelled)return;
      setConnected(false);
      if(failures.current>=5){setClosed(true);return}
      timer=window.setTimeout(()=>setRetry(n=>n+1),1000*2**failures.current++);
    };
    (async () => {
      // Pick the player's selected deck (falls back to most recent) to load into the room.
      try {
        const d = (await api.decks()) as { decks: Deck[] };
        if (!cancelled && d.decks.length) {
          let picked: string | null = null;
          try { picked = localStorage.getItem('riftroom_selected_deck'); } catch { /* private mode */ }
          const deck = d.decks.find((x) => x.id === picked) || d.decks[0];
          deckRef.current = deck.cards;
          sideboardRef.current = deck.sideboard || [];
        }
      } catch { /* no deck — connect empty */ }
      if (cancelled) return;
      ws = new WebSocket(roomWsUrl(code, user.name, deckRef.current));
      wsRef.current = ws;
      ws.onopen = () => {if(!cancelled)setClosed(false)};
      ws.onmessage = (ev) => {
        if(cancelled)return;
        try {
          const msg = JSON.parse(ev.data);
          const norm = (g: any) => {
            // Games persisted before the Chain/showdown update lack these fields —
            // fill defaults so the game view renders instead of crashing.
            if (!g || typeof g !== 'object') return g;
            g.chain = g.chain || [];
            g.awaiting = g.awaiting || [];
            g.showdown = g.showdown || null;
            g.spellsPlayed = g.spellsPlayed || {};
            for (const p of Object.values(g.players || {})) {
              (p as any).legendExhausted = (p as any).legendExhausted || false;
              (p as any).base = (p as any).base || [];
              (p as any).hand = (p as any).hand || [];
            }
            return g;
          };
          if (msg.type === 'state') { failures.current=0; setConnected(true); setState(msg.state); if (msg.game !== undefined) {setGame(norm(msg.game));refresh(n=>n+1)} }
          else if(msg.type==='clock')setClock(msg.deadline);
          else if(msg.type==='table_tools')setTools(msg);
          else if (msg.type === 'chat_sync') setState(s=>s?{...s,chat:msg.chat}:s);
          else if (msg.type === 'presence_snapshot') setPresence(Object.fromEntries(msg.players.map((p:PlayerState)=>[p.id,p.online])));
          else if (msg.type === 'game') setGame(norm(msg.game));
          else if (msg.type === 'error') { setError(msg.message); setTimeout(() => setError(''), 6000); }
        } catch { /* ignore */ }
      };
      ws.onclose = reconnect;
      ws.onerror = () => setConnected(false);
    })().catch(reconnect);
    const offline=()=>ws?.close();
    window.addEventListener('offline',offline);
    return () => { cancelled = true; window.removeEventListener('offline',offline); clearTimeout(timer); ws?.close(); };
  }, [code, user.name,retry]);

  useEffect(()=>{
    const keys=(e:KeyboardEvent)=>{
      if(e.ctrlKey||e.altKey||e.metaKey||e.repeat||image||!connected||!state ||
        (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input,select,textarea,dialog'))))return;
      switch(e.key.toLowerCase()){
        case 'i':setInspect(v=>!v);break;
        case 'escape':setInspect(false);break;
        case 'd':if(!game && !tools.undo?.requested)send({type:'draw_cards',n:1});break;
        case '/':e.preventDefault();setWide(false);requestAnimationFrame(()=>document.getElementById('table-chat')?.focus());break;
      }
    };
    window.addEventListener('keydown',keys);
    return ()=>window.removeEventListener('keydown',keys);
  },[connected,image,state,game,tools,send]);

  const players = useMemo(() => (state ? Object.values(state.players).map(p=>({...p,online:p.isBot || (presence[p.id] ?? p.online)})) : []), [state,presence]);
  useEffect(()=>{
    const previous=rivals(user.id);
    const recent=players.filter(p=>!p.isBot && p.id!==user.id && p.online).map(p=>({
      id:p.id,name:p.name,code,favorite:previous.find(x=>x.id===p.id)?.favorite
    }));
    if(recent.length)remember(user.id,[...recent,...previous.filter(p=>!recent.some(x=>x.id===p.id))]
      .filter((p,i)=>p.favorite || i<12));
  },[players,user.id,code]);
  const me = players.find((p) => p.id === user.id);
  const others = players.filter((p) => p.id !== user.id);

  if (closed) return <p className="wrap">Connection closed. The room may be full or unavailable. <button onClick={()=>location.reload()}>Reconnect</button> <a href="#lobby">Back to lobby</a></p>;
  if (!connected || !state) return <p className="wrap" role="status">{connected ? 'Loading room…' : failures.current ? 'Reconnecting to the table… Attempt '+failures.current+' of 5' : 'Connecting to room…'} <a href="#lobby">Lobby</a></p>;

  return (
    <div className={'wrap tabletop'+(game?.status==='playing'?' playing':'')+(wide&&game?' wide':'')+(settings.still?' still':'')+(inspect?' inspecting':'')} style={{ paddingTop: 20 }}
      {...events}>
      {panel}
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <div className="row">
          <h2 style={{ margin: 0 }}>Room</h2>
          <span className="roomcode">{code}</span>
          <span className="badge">{state.mode||(state.publicRoom?'Public 1v1':'Private')}</span>
          {state.mode ? game?.status==='gameover'?<a href="#lobby">View results</a>:<button onClick={()=>{if(confirm(game?.status==='setup'?'Cancel setup without a result?':'Concede this match? This counts as a loss.'))send({type:'concede'})}}>{game?.status==='setup'?'Cancel setup':'Concede'}</button>:<button onClick={async()=>{
            try{await navigator.clipboard.writeText(link);setInvite('Copied');setTimeout(()=>setInvite(''),2500)}
            catch{setInvite(link)}
          }}>Copy invite link</button>}
          <span role="status">{invite}</span>
          <span className="badge">{connected ? '● connected' : '○ reconnecting…'}</span>
        </div>
        <div className="row">
          {!state.mode && !game && (!state.publicRoom || state.hostId===user.id) && <button className="primary" onClick={() => send({ type: 'game_start' })}>Start game</button>}
          {!state.mode && !state.publicRoom && (!game || game.status !== 'playing') && !others.some((p) => p.isBot) && (
            <span className="row" style={{ gap: 6 }}>
              <select className="input" style={{ width: 120, padding: '6px 8px' }} value={botLevel} onChange={(e) => setBotLevel(e.target.value as 'easy' | 'normal' | 'hard')}>
                <option value="easy">Easy bot</option>
                <option value="normal">Normal bot</option>
                <option value="hard">Elite bot</option>
              </select>
              <button className="primary" onClick={() => send({ type: 'game_add_bot', level: botLevel })}>⚔ Play vs bot</button>
            </span>
          )}
          {!state.mode && game && (!state.publicRoom || (game.status==='gameover' && state.hostId===user.id)) && <button disabled={game.status==='gameover' && Object.keys(game.players).some(id=>!state.players[id]?.isBot && !tools.ready.includes(id))} onClick={() => send({ type: 'game_start' })}>{game.status==='gameover'?'Rematch':'Restart game'}</button>}
          {game&&<><button aria-expanded={!wide} onClick={()=>setWide(!wide)}>{wide?'Show chat & log':'Hide chat & log'}</button>{settings.controls}</>}
        </div>
      </div>
      <div className="row">{others.map(p=><span key={p.id} className="badge">{p.name} · {p.online?'Online':'Away'}</span>)}</div>
      {!state.mode&&<TableTools sideboard={sideboardRef.current} tools={tools} uid={user.id} players={state.players} send={send} inspect={inspect} toggle={()=>setInspect(!inspect)} />}
      {error && <div className="error" style={{ marginBottom: 8 }}>{error}</div>}

      {game ? (
        <div className="room-grid">
          <div>
            {clock&&game.status!=='gameover'&&<MatchClock deadline={clock} name={clock.who===user.id?'You':state.players[clock.who]?.name||'Opponent'}/>}
            <GameView still={settings.still} ctx={settings.ctx} key={revision} game={game} userId={user.id} send={send} />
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
        <div className="row">{['Good luck!','Nice play!','GG'].map(text=><button key={text} onClick={()=>send({type:'chat_send',text})}>{text}</button>)}</div>
        <History entries={[...state.log,...(game?.log||[]),...state.chat]}/>
        <form onSubmit={(e) => { e.preventDefault(); if (chatText.trim()) { send({ type: 'chat_send', text: chatText }); setChatText(''); } }}>
          <div className="row" style={{ marginTop: 8 }}>
            <input id="table-chat" value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Say something…" />
            <button type="submit">Send</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------------- Rules-engine game view ----------------


function TurnStrip({ game, userId, send }: { game: GameState; userId: string; send: (m: object) => void }) {
  const me = game.players[userId];
  const sd = game.showdown;
  const iHavePriority = game.awaiting[0]===userId;
  const myFocus = sd?.focusId === userId;
  return (
    <>
      <div className="turn-console"><MatchBar game={game} userId={userId} send={send}/>
        {me&&<nav aria-label="Jump to table area">{[['battlefields','Fields'],['your-base','Base'],['your-hand','Hand · '+me.hand.length]].map(([id,label])=>
          <button key={id} onClick={()=>{const el=document.getElementById(id);el?.focus({preventScroll:true});el?.scrollIntoView({block:'start'})}}>{label}</button>)}</nav>}</div>
      {sd && (
        <div className="card" style={{ padding: '8px 14px', marginBottom: 8, borderColor: '#b3554d' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span>⚔ <b>Showdown at {game.battlefields[sd.bfIdx]?.name}</b> — Focus: <b>{game.players[sd.focusId]?.name}</b>.
              {myFocus && game.chain.length === 0 ? ' Play an [Action]/[Reaction] card or pass.' : game.chain.length ? ' An effect waits on the Chain.' : ' Waiting…'}</span>
          </div>
        </div>
      )}
      {game.chain.length > 0 && (
        <div className="card" style={{ padding: '8px 14px', marginBottom: 8, borderColor: 'var(--accent-2)' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span>
              ⛓ On the Chain:{' '}
              {game.chain.map((c) => (
                <button key={c.id} data-card={c.code} data-inspect className="badge lens-link" style={{ marginRight: 6 }}>
                  {c.name} ({game.players[c.ownerId]?.name}){c.targetIid ? ' → targeted' : ''}
                </button>
              ))}
            </span>
          </div>
          {iHavePriority && <p className="note" style={{ margin: '6px 0 0' }}>Play a [Reaction] card to answer, or pass. When everyone passes, the newest effect resolves first.</p>}
        </div>
      )}
      {!sd && game.chain.length === 0 && me?.legendExhausted && <div className="card" style={{ padding: '6px 14px', marginBottom: 8 }}><span className="note">Your Legend is exhausted this turn.</span></div>}
    </>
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

/** First to 8 victory points wins (Core Rules 106). */
const VICTORY_SCORE = 8;

/** The opponent's own 1-8 point dial, on their side of the mat above their hand. */
function OpponentPoints({ player }: { player: GamePlayer }) {
  const score = Math.max(0, Math.min(VICTORY_SCORE, Number(player.score) || 0));
  const full = score >= VICTORY_SCORE;
  const title = `${player.name}: ${score} of ${VICTORY_SCORE} victory points`;
  return (
    <div key={score} className="pointwheel" title={title}>
      <svg viewBox="0 0 124 124" width="84" height="84" role="img" aria-label={title}>
        <circle cx="62" cy="62" r="57" fill="none" stroke="rgba(201,168,106,.22)" strokeDasharray="2 3" />
        {Array.from({ length: VICTORY_SCORE }, (_, i) => {
          const angle = (i - 2) * Math.PI / 4;
          const x = 62 + 45 * Math.cos(angle), y = 62 + 45 * Math.sin(angle);
          const earned = score >= i + 1;
          return <g key={i}>
            <circle cx={x} cy={y} r="9.5" fill={earned ? '#7fd4c1' : 'rgba(6,13,26,.75)'}
              stroke={earned ? '#7fd4c1' : 'rgba(201,168,106,.45)'} style={{ transition: 'fill .3s ease, stroke .3s ease' }} />
            <text x={x} y={y + 3.5} textAnchor="middle" fontSize="9" fontWeight="700" fill={earned ? '#08131d' : '#c9a86a'}>{i + 1}</text>
          </g>;
        })}
        <circle cx="62" cy="62" r="19" fill={full ? '#7fd4c1' : 'rgba(6,13,26,.85)'} stroke="#7fd4c1" strokeWidth="1.5" />
        <text x="62" y="68" textAnchor="middle" fontSize="17" fontWeight="800" fill={full ? '#08131d' : '#7fd4c1'}>{score}</text>
      </svg>
      <span className="pw-cap"><b>{score}</b>/{VICTORY_SCORE} pts</span>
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

function Trash({p,defs}:{p:GamePlayer;defs:Defs}){
  return <div className="trashstack">{p.trash.length ? <details className="lens-trash">
              <summary>View ({p.trash.length})</summary>
              {p.trash.slice().reverse().map(u=><button key={u.iid} className="lens-link" data-card={u.code} data-inspect>{defs[u.code]?.fullName||u.name}</button>)}
            </details> : <DeckStack count={0}/>}
 {p.banished?.length?<details className="lens-trash"><summary>Banished ({p.banished.length})</summary>
 {p.banished.map(u=><button key={u.iid} className="lens-link" data-card={u.code} data-inspect>{defs[u.code]?.fullName||u.name}</button>)}</details>:null}</div>;
}

function PlayerHalf({ legendFocus,champion,p, defs, userId, send, isMyTurn, me, bfNames, dragProps, onUnitClick, isTargetable, onStartTarget }: {
  champion?:React.ReactNode;
  legendFocus?:boolean; p: GamePlayer; defs: Defs; userId: string; send: (m: object) => void; isMyTurn: boolean; me: boolean;
  bfNames: string[]; dragProps?: { onDragStart: (d: { kind: 'move' | 'play'; iid: string }) => void; baseDrop?: Record<string, unknown> };
  onUnitClick?: (u: GameUnit) => void; isTargetable?: (u: GameUnit) => boolean;
  onStartTarget?: (iid: string, def: CardRow, forLegend?: boolean) => void;
}) {
  const legend = p.legendCode ? defs[p.legendCode] : undefined;
  const champ = (p.championZone || [])[0];
  return (
    <div id={me?"your-base":undefined} tabIndex={me?-1:undefined} className={`matgrid ${me ? 'me' : 'opp'}`}>
      {me ? (
        <>
          <MatZone label="Hero" area="hero">
            {legend?.imageUrl ? (
              <div className="tile">
                <div className={`tile-imgwrap ${me && (isMyTurn || legendFocus) && !p.legendExhausted && legend.act ? '' : ''}`}
                  style={{ cursor: me && (isMyTurn || legendFocus) && !p.legendExhausted && legend.act ? 'pointer' : 'default' }}
                  onClick={() => {
                    if (!(me && (isMyTurn || legendFocus) && !p.legendExhausted && legend.act)) return;
                    if (legend.act.needUnit || legend.act.fx?.some((f) => f.k === 'discard')) {
                      onStartTarget?.(p.legendCode as string, legend, true);
                    } else {
                      send({ type: 'game_legend_ability' });
                    }
                  }}>
                  <img data-piece={legend.code} tabIndex={0} data-card={legend.code} className="tile-img" src={legend.imageUrl} alt={p.legendName || 'legend'}
                    title={`${p.legendName || ''} (Legend) · ${p.xp} XP${legend.act ? ' · click: use ability (exhausts Legend)' : ''}${p.legendExhausted ? ' — exhausted' : ''}`}
                    onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor({ name: p.legendName || 'legend' }); }}
                    style={p.legendExhausted ? { filter: 'grayscale(1) brightness(.7)' } : undefined} />
                  <span className="stat xp" title="XP for Level abilities">{p.xp}</span>
                </div>
                <span className="uname">{p.legendName}</span>
              </div>
            ) : <div className="empty-slot">No legend</div>}
          </MatZone>
          <MatZone label="Champion" area="champ">
            {champ
              ? champion
              : <div className="empty-slot">No champion</div>}
          </MatZone>
          <MatZone label="Base" area="base">
            <div className="miniunits" {...(dragProps?.baseDrop || {})}>
              {p.base.filter(u=>!u.attached).map((u) => me
                ? <BaseTile select={isTargetable?.(u)?()=>onUnitClick?.(u):undefined} key={u.iid} u={u} defs={defs} send={send} bfCount={bfNames.length} isMyTurn={isMyTurn}
                    draggable={isMyTurn && !u.exhausted&&!u.cantMove&&isFighter(u,k=>defs[k])} onDragStart={() => dragProps?.onDragStart?.({ kind: 'move', iid: u.iid })} />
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
            <Trash p={p} defs={defs}/>
          </MatZone>
        </>
      ) : (
        <>
          <MatZone label="Trash" area="trash">
            <Trash p={p} defs={defs}/>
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
              {p.base.filter(u=>!u.attached).map((u) => (
                <CardTile key={u.iid} u={u} def={defs[u.code]}
                  onClick={onUnitClick && isTargetable?.(u) ? () => onUnitClick(u) : undefined}
                  highlight={!!isTargetable?.(u)} />))}
              {p.base.length === 0 && <span className="empty-hint">empty</span>}
            </div>
          </MatZone>
          <MatZone label="Champion" area="champ">
            {champ
              ? <div className="tile"><CardTile u={champ} def={defs[champ.code]} /><span className="uname">{champ.name}</span></div>
              : <div className="empty-slot">No champion</div>}
          </MatZone>
          <MatZone label="Hero" area="hero">
            {legend?.imageUrl
              ? <img tabIndex={0} data-card={legend.code} className="champ-img" src={legend.imageUrl} title={`${p.legendName || ''} (Legend)`} alt={p.legendName || 'legend'} />
              : <div className="empty-slot">No legend</div>}
          </MatZone>
        </>
      )}
    </div>
  );
}

export function GameView({ game, userId, send, still, ctx }: { still:boolean;ctx?:AudioContext;game: GameState; userId: string; send: (m: object) => void }) {
  const [defs, setDefs] = useState<Defs>({});
  const [equipPick,chooseEquipment]=useState<{gear:string;host?:string}|null>(null);
  const [targeting, setTargeting] = useState<{ iid: string; spellCode: string; forLegend?: boolean; stageIdx: number; collected: Record<string, string | number> } | null>(null);
  const [dragging, setDragging] = useState<{ kind: 'move' | 'play'; iid: string } | null>(null);
  useEffect(() => {
    loadCards().then((cards) => {
      const m: Defs = {};
      for (const c of cards) m[c.code] = c;
      setDefs(m);
    });
  }, []);

  const {root,notice}=useTableFeedback(game,userId,still,ctx);
  useEffect(()=>{
    const cancel=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){setTargeting(null);chooseEquipment(null);setDragging(null)}};
    window.addEventListener('keydown',cancel);return()=>window.removeEventListener('keydown',cancel);
  },[]);
  useEffect(()=>{
    if(targeting&&!rules[targeting.spellCode])requestAnimationFrame(()=>{
      const el=document.querySelector<HTMLElement>('.arena [data-aim],.arena .hand-card[data-hint="Discard"]');
      if(el){el.scrollIntoView({block:'center'});el.focus({preventScroll:true})}
    })
  },[targeting]);
  if(game.status==='gameover')return <Result game={game} userId={userId}/>;
  if (game.status === 'setup') return <SetupView game={game} userId={userId} send={send} defs={defs} />;

  const me = game.players[userId];
  const opp = Object.values(game.players).filter((p) => p.userId !== userId);
  const openMain = !targeting && game.status === 'playing' && game.activePlayer === userId && game.phase === 'main'&&!game.chain.length&&!game.showdown&&!game.decisions?.length;
  const isMyTurn = openMain && !equipPick;
  const bfNames = game.battlefields.map((b) => b.name);
  const spellDef = targeting?.spellCode ? defs[targeting.spellCode] : undefined;
  const stages: { k: 'addCost' | 'discard' | 'unit' | 'bf'; label: string }[] = [];
  if (targeting && spellDef) {
    if (targeting.forLegend) {
      if (spellDef.act?.needUnit) stages.push({ k: 'unit', label: 'Choose a target unit' });
      if (spellDef.act?.fx?.some((f) => f.k === 'discard')) stages.push({ k: 'discard', label: 'Choose a card from your hand to discard' });
    } else {
      if (spellDef.addCost) stages.push({ k: 'addCost', label: 'Choose a friendly unit to exhaust (additional cost)' });
      if (spellDef.needUnit) stages.push({ k: 'unit', label: `Choose a target unit${spellDef.unitScope === 'friendly' ? ' (friendly)' : spellDef.unitScope === 'enemy' ? ' (enemy)' : ''}${spellDef.fx?.some((f) => f.bf) ? ' at a battlefield' : ''}` });
      if (spellDef.needBf) stages.push({ k: 'bf', label: 'Choose a battlefield' });
    }
  }
  const stage = targeting ? stages[Math.min(targeting.stageIdx, stages.length - 1)] : null;

  const atBf = (u: GameUnit) => game.battlefields.some((b) => b.units.some((x) => x.iid === u.iid));
  const unitOk = (u: GameUnit) => {
    if (!targeting || !stage) return false;
    if(stage.k==='addCost')return isFighter(u,k=>defs[k])&&u.ownerId===userId&&!u.exhausted;
    if(!spellDef||stage.k!=='unit')return false;
    const def=targeting.forLegend?{...spellDef,fx:spellDef.act?.fx,unitScope:spellDef.act?.unitScope}:spellDef;
    return canTarget(def,u,userId,defs,atBf(u));
  };
  const advance = (collected: Record<string, string | number>) => {
    if (!targeting) return;
    const next = { ...targeting, collected: { ...targeting.collected, ...collected }, stageIdx: targeting.stageIdx + 1 };
    if (next.stageIdx >= stages.length) {
      const c = next.collected;
      if (targeting.forLegend) send({ type: 'game_legend_ability', targetIid: c.targetIid, discardIid: c.discardIid });
      else send({ type: 'game_play', iid: targeting.iid, bfIdx: c.bfIdx ?? null, targetIid: c.targetIid ?? null, addCostIid: c.addCostIid ?? null, discardIid: c.discardIid ?? null });
      setTargeting(null);
    } else {
      setTargeting(next);
    }
  };
  const onUnitClick = (u: GameUnit) => {
    if (!targeting || !stage) return;
    if (stage.k === 'addCost' && unitOk(u)) advance({ addCostIid: u.iid });
    else if (stage.k === 'unit' && unitOk(u)) advance({ targetIid: u.iid });
  };
  const onHandCardClick = (u: GameUnit) => {
    if (targeting && stage?.k === 'discard') advance({ discardIid: u.iid });
  };
  const onBfClick = (i: number) => {
    if (targeting && stage?.k === 'bf') advance({ bfIdx: i });
  };
  const dropOn = (bfIdx: number | null) => ({
    onDragOver: (e: React.DragEvent) => { if (dragging) {e.preventDefault();e.dataTransfer.dropEffect='move';} },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const iid = e.dataTransfer.getData('text/plain');
      if (!iid || !dragging || iid!==dragging.iid) { setDragging(null); return; }
      if (dragging.kind === 'move') send({ type: 'game_move', iid, bfIdx });
      else send({ type: 'game_play', iid, bfIdx });
      setDragging(null);
    },
  });
  const dragProps = {
    onDragStart: (d: { kind: 'move' | 'play'; iid: string }) => setDragging(d),
    baseDrop: {...dropOn(null),'data-drop':dragging?'active':undefined},
  };
  const onStartTarget = (iid: string, def: CardRow, forLegend?: boolean) =>
    setTargeting({ iid, spellCode: def.code, forLegend, stageIdx: 0, collected: {} });
  const isTargetable = (u: GameUnit) => (stage?.k === 'addCost' || stage?.k === 'unit') && unitOk(u);
  const needsBf = stage?.k === 'bf';

  return (
    <div className="arena" ref={root}>
      {notice&&<div className="match-notice" role="status">{notice}</div>}
      {(dragging||stage)&&<Aim source={dragging?.iid||(targeting?.forLegend?targeting.spellCode:targeting?.iid)||''}/>}
      <TurnStrip game={game} userId={userId} send={send} />
      {game.decisions?.length?<Pending key={game.decisions[0].key} game={game} userId={userId} send={send}/>:targeting&&spellDef&&rules[spellDef.code]?<Cast key={targeting.iid} game={game} send={send} defs={defs} code={spellDef.code} iid={targeting.iid} userId={userId} close={()=>setTargeting(null)}/>:null}
      {targeting && stages.length > 0 && !rules[targeting.spellCode] && (
        <div className="card target-step" style={{ padding: '8px 14px', marginBottom: 8, borderColor: 'var(--accent-2)' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span>🎯 <b>{targeting.forLegend ? 'Legend ability' : spellDef?.name}</b> ({targeting.stageIdx + 1}/{stages.length}): {stages[targeting.stageIdx]?.label} — click a highlighted target.</span>
            <button onClick={() => setTargeting(null)}>Cancel</button>
          </div>
        </div>
      )}
      <EquipmentTable game={game} defs={defs} userId={userId} send={send} active={openMain}
        pick={equipPick} choose={chooseEquipment} target={isTargetable} select={onUnitClick}>
      <div className="playmat" data-showdown={game.showdown?.bfIdx} onDragEnd={()=>setDragging(null)}>
        {opp.map((p) => (
          <div key={p.userId}>
            <div className="oppbar">
              <div className="handslip" title={`Hand: ${p.hand.length}`}>
                {Array.from({ length: Math.min(p.hand.length, 10) }, (_, i) => <div key={i} className="handback" />)}
                <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 8, alignSelf: 'center' }}>{p.name}'s hand ×{p.hand.length}</span>
              </div>
              <OpponentPoints player={p} />
            </div>
            <PlayerHalf p={p} defs={defs} userId={userId} send={send} isMyTurn={isMyTurn} me={false}
              bfNames={bfNames} onUnitClick={onUnitClick} isTargetable={isTargetable} onStartTarget={onStartTarget} />
          </div>
        ))}
        <div className="bfstrip" id="battlefields" tabIndex={-1}>
          {game.battlefields[0] && (
            <Battlefield players={game.players} showdown={game.showdown} choose={needsBf?onBfClick:undefined} idx={0} bf={game.battlefields[0]} userId={userId} send={send} isMyTurn={isMyTurn} defs={defs}
              controllerName={game.battlefields[0].controllerId ? game.players[game.battlefields[0].controllerId]?.name : null}
              onUnitClick={onUnitClick} isTargetable={isTargetable}
              onDragStart={(d) => setDragging(d)} drop={dragging ? dropOn(0) : undefined} dragging={!!dragging} />
          )}
          <div className="wheelbox"><ScoreWheel game={game} userId={userId} /></div>
          {game.battlefields[1] && (
            <Battlefield players={game.players} showdown={game.showdown} choose={needsBf?onBfClick:undefined} idx={1} bf={game.battlefields[1]} userId={userId} send={send} isMyTurn={isMyTurn} defs={defs}
              controllerName={game.battlefields[1].controllerId ? game.players[game.battlefields[1].controllerId]?.name : null}
              onUnitClick={onUnitClick} isTargetable={isTargetable}
              onDragStart={(d) => setDragging(d)} drop={dragging ? dropOn(1) : undefined} dragging={!!dragging} />
          )}
        </div>
        {me && <PlayerHalf legendFocus={!targeting && game.showdown?.focusId===userId && !game.chain.length && !game.decisions?.length && ['ven-147-166','ven-193-166','ven-193-star-166'].includes(me.legendCode||'')} p={me} champion={<Hand champion game={game} userId={userId} defs={defs} send={send} target={onStartTarget}
          discard={false} choose={onHandCardClick} busy={!!equipPick||!!targeting||!!game.decisions?.length}
          fallback={placeholderFor} drag={iid=>setDragging(iid?{kind:'play',iid}:null)}/>} defs={defs} userId={userId} send={send} isMyTurn={isMyTurn} me
          bfNames={bfNames} dragProps={dragProps} onUnitClick={onUnitClick} isTargetable={isTargetable} onStartTarget={onStartTarget} />}
      </div>
      </EquipmentTable>
      {me&&<Hand game={game} userId={userId} defs={defs} send={send} target={onStartTarget}
        discard={stage?.k==='discard'} choose={onHandCardClick} busy={!!equipPick||!!targeting||!!game.decisions?.length}
        fallback={placeholderFor} drag={iid=>setDragging(iid?{kind:'play',iid}:null)}/>}

    </div>
  );
}

function SetupView({ game, userId, send, defs }: { game: GameState; userId: string; send: (m: object) => void; defs: Defs }) {
  const me = game.players[userId];
  const [legends, setLegends] = useState<CardRow[]>([]);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => { loadCards().then((c) => setLegends(c.filter((x) => x.type === 'Legend'))); }, []);
  const matches = legends.filter(l=>cardSearch(l,q)).slice(0, 8);

  if (!me) return <p className="note">You are not part of this game.</p>;
  const units=me.mainDeck.filter(u=>defs[u.code]?.type==='Unit');
  const champions=units.filter(u=>eligible(me.legendName||'',defs[u.code]));
  const preferred=champions.find(u=>u.code===me.preferredChampion);
  const options=[...new Map((champions.length?champions:units).map(u=>[u.code,u])).values()]
    .sort((a,b)=>Number(b.code===preferred?.code)-Number(a.code===preferred?.code));
  return (
    <div className="board">
      <div className="card">
        <h3>Setup — {me.name}</h3>
        {!me.legendCode && (
          <>
            <p className="note">Pick your Champion Legend (rule 111 — it stays in your Legend Zone all game).</p>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Legends or Champions…" style={{ marginBottom: 8 }} />
            <div className="handrow">
              {matches.map((l) => (
                <div key={l.code} className="tile" style={{ cursor: 'pointer' }} onClick={() => send({ type: 'game_legend', code: l.code })}>
                  <div className="tile-imgwrap">
                    <img tabIndex={0} data-card={l.code} className="tile-img" src={l.imageUrl || placeholderFor(l)} alt={l.name}
                      onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(l); }} />
                  </div>
                  <span className="uname">{l.name} · {legendChampion(l.name)}</span>
                </div>
              ))}
            </div>
          </>
        )}
        {me.legendCode && (
          <div className="row">
            {defs[me.legendCode]?.imageUrl
              ? <img tabIndex={0} data-card={me.legendCode} src={defs[me.legendCode].imageUrl} alt={me.legendName || ''} style={{ width: 56, height: 56, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border)' }} />
              : null}
            <div><b>Legend:</b> {me.legendName} <span className="badge">locked in</span></div>
          </div>
        )}
        {me.legendCode && !(me.championZone || []).length && (
          <>
            <p className="note" style={{ marginTop: 12 }}>Now pick your chosen champion (rule 112 — it leaves your Main Deck and sits face-up in your Champion Zone; you can play it from there later).</p>
            {preferred&&<p className="note">Your saved preference is first. Confirm it or choose another Champion below.</p>}
            <div className="handrow">
              {!champions.length && !!units.length && <p className="note">No matching champion. For practice, choose any unit.</p>}
              {options.map((u) => (
                <button key={u.iid} className="tile setup-choice" type="button" onClick={() => send({ type: 'game_champion', code: u.code })}>
                  {preferred?.code===u.code&&<span className="badge">Preferred</span>}
                  <div className="tile-imgwrap">
                    <img tabIndex={0} data-card={u.code} className="tile-img" src={u.imageUrl || placeholderFor(u)} title={u.code} alt=""
                      onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(u); }} />
                  </div>
                  <span className="uname">{defs[u.code]?.fullName||u.name}</span><small>{u.code}</small>
                </button>
              ))}
            </div>
          </>
        )}
        {(me.championZone || []).length > 0 && (
          <p><b>Champion:</b> {defs[me.championZone[0].code]?.fullName||me.championZone[0].name} <span className="badge">in your Champion Zone</span></p>
        )}
        <p className="note" style={{ marginTop: 12 }}>
          Battlefields for this game (one per player, chosen at random from three offered — rule 114):
          {game.battlefields.map((b) => ` ${b.name}`).join(' · ')}
        </p>
      </div>
      <div className="card">
        <h3>Opening hand — mulligan up to two (rule 118)</h3>
        <div className={me.mulliganTaken?"handrow redrawn":"handrow"}>
          {me.hand.map((u) => (
            <div key={u.iid} className="tile" style={{ cursor: 'pointer' }}
              onClick={() => setPicked((p) => p.includes(u.iid) ? p.filter((x) => x !== u.iid) : p.length < 2 ? [...p, u.iid] : p)}>
              <div className="tile-imgwrap">
                <img tabIndex={0} data-card={u.code} className="tile-img" style={picked.includes(u.iid) ? { outline: '2px solid var(--danger)' } : {}}
                  src={u.imageUrl || placeholderFor(u)} title={u.name} alt={u.name}
                  onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(u); }} />
              </div>
              <span className="uname">{u.name}</span>
            </div>
          ))}
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button disabled={picked.length === 0 || me.mulliganTaken || me.ready}
            onClick={() => { send({ type: 'game_mulligan', iids: picked }); setPicked([]); }}>
            Replace {picked.length} card{picked.length === 1 ? '' : 's'}
          </button>
          <button className="primary" disabled={me.ready || (!!champions.length && !me.championZone.length)} onClick={() => send({ type: 'game_ready' })}>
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

function Battlefield({ players,showdown,choose,idx, bf, userId, send, isMyTurn, defs, controllerName, onUnitClick, isTargetable, onDragStart, drop, dragging }: {
  players:GameState["players"];showdown:Showdown|null;choose?:(idx:number)=>void;idx: number; bf: Battlefield; userId: string; send: (m: object) => void; isMyTurn: boolean; defs: Defs; controllerName: string | null;
  onUnitClick?: (u: GameUnit) => void; isTargetable?: (u: GameUnit) => boolean;
  onDragStart?: (d: { kind: 'move' | 'play'; iid: string }) => void;
  drop?: Record<string, unknown>; dragging?: boolean;
}) {
  const lookup=(code:string)=>defs[code];
  const fight=showdown?.bfIdx===idx?combat(bf.units,showdown.starterId,lookup,bf.code,players):null;
  const mine = bf.controllerId === userId;
  const theirs = !!bf.controllerId && !mine;
  return (
    <div data-field={idx} className={`bf ${mine ? 'mine' : ''} ${theirs ? 'theirs' : ''}`}
      {...(drop || {})}
      style={drop && dragging ? { outline: '2px dashed var(--accent-2)' } : undefined}>
      <div className="bf-banner" style={bf.imageUrl ? { backgroundImage: `url(${bf.imageUrl})` } : {}}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <button className="bf-name lens-link" data-card={bf.code} data-inspect>{bf.name}</button>
            <div className="bf-ctrl">
              {controllerName ? <><span className="who">{mine?'Your control':controllerName+' controls'}</span></> : <span className="free">Open</span>}
            </div>
          </div>
          <span className="badge">Battlefield {idx + 1}</span>
        </div>
      </div>
      {fight&&<div className="clash" role="status">
        <span>{showdown?.starterId===userId?'You attack':'They attack'} <b>{fight.atkMight}</b></span>
        <small>Might</small>
        <span><b>{fight.defMight}</b> {showdown?.starterId===userId?'They defend':'You defend'}</span>
      </div>}
      {choose&&<button className="choose-field" data-aim onClick={()=>choose(idx)}>Target {bf.name}</button>}
      <div className="bf-units">
        {bf.units.filter(u=>!u.attached).map((u) => (
          <div key={u.iid} className="tile" data-side={u.ownerId===userId?'ally':'rival'}>
            <small>{u.ownerId===userId?'Yours':'Opponent'}{u.stunned?' · Stunned':''}</small>
            <div draggable={u.ownerId === userId && isMyTurn && !u.exhausted&&!u.cantMove&&isFighter(u,lookup)}
              onDragStart={(e) => { e.dataTransfer.setData('text/plain', u.iid); onDragStart?.({ kind: 'move', iid: u.iid }); }}>
              <CardTile u={u} def={defs[u.code]}
                onClick={onUnitClick && isTargetable?.(u) ? () => onUnitClick(u) : undefined}
                highlight={!!isTargetable?.(u)} />
            </div>
            <span className="uname">{u.name}</span>
            {u.ownerId === userId && isMyTurn && !u.exhausted && !u.cantMove && isFighter(u,lookup) && !isTargetable?.(u) && (
              <div className="tilebtns">
                {bf.code!=='ogn-295-298' && u.code!=='unl-111-219' && <button onClick={() => send({ type: 'game_move', iid: u.iid, bfIdx: null })}>→ Home</button>}
                {canCross(u,defs[u.code]?.ability||'',bf.code,bf.units) && <button onClick={()=>send({type:'game_move',iid:u.iid,bfIdx:1-idx})}>→ BF{2-idx}</button>}
              </div>
            )}
          </div>
        ))}
        {bf.units.length === 0 && <span className="empty-hint">No units here.</span>}
      </div>
    </div>
  );
}

function CardTile({ u, def, onClick, highlight, grayed }: { u: GameUnit; def?: CardRow; onClick?: () => void; highlight?: boolean; grayed?: boolean }) {
  const equipment=useEquipment(u);
  if(equipment.select){onClick=equipment.select;highlight=true;}
  const value=might(u,false,()=>def);
  const cls = `tile-img ${u.exhausted ? 'ex' : ''}`.trim();
  return (
    <>
    <div {...equipment.drag} data-piece={u.iid} data-aim={highlight||undefined} role={onClick?'button':undefined} tabIndex={onClick?0:undefined} aria-label={onClick?'Target '+u.name:undefined}
      onKeyDown={e=>{if(onClick&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onClick()}}} className="tile-imgwrap" style={onClick ? { cursor: 'pointer' } : undefined} onClick={onClick} >
      <img tabIndex={0} draggable={equipment.action ? false : undefined} data-card={u.code} className={cls}
        style={highlight ? { outline: '2px solid var(--accent-2)' } : grayed ? { opacity: 0.4 } : undefined}
        src={u.imageUrl || placeholderFor(u)}
        title={`${u.name}${u.exhausted ? ' — exhausted' : ''}${u.stunned ? ' — stunned' : ''}${def ? ` · ${def.energy ?? '?'}⚡ / ${def.might ?? '?'} might${def.kw && Object.keys(def.kw).length ? ' · ' + Object.keys(def.kw).join(', ') : ''}${def.ability ? ' — ' + def.ability.slice(0, 140) : ''}` : ''}`}
        alt={u.name}
        onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(u); }} />
      {def && def.energy != null && <span className="stat energy" title="Energy cost">{def.energy}</span>}
      {isFighter(u,()=>def)&&<span className="stat might" title="Current Might before combat bonuses">{value}</span>}
      {!!u.equipmentMight && <span className="equip-bonus" title="Might from Equipment">+{u.equipmentMight}</span>}
      {u.damage > 0 && <span className="stat dmg" title="Damage marked">{u.damage}</span>}
      {(u.buffT!==0||u.buff||u.empowered)&&<span className="stat buff" title="Might change">{u.empowered?'E ':''}{(u.buffT||0)+(u.buff?1+(u.bonus||0):0)}</span>}
    </div>
    {equipment.stack}{equipment.action}</>
  );
}

function BaseTile({ select,u, defs, send, bfCount, isMyTurn, draggable, onDragStart }: {
  select?:()=>void;u: GameUnit; defs: Defs; send: (m: object) => void; bfCount: number; isMyTurn: boolean; draggable?: boolean; onDragStart?: () => void;
}) {
  return (
    <div className="tile" draggable={!!draggable}
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', u.iid); onDragStart?.(); }}>
      <CardTile u={u} def={defs[u.code]} onClick={select} highlight={!!select} />
      <span className="uname">{u.name}</span>
      {!select && isMyTurn && !u.exhausted && !u.cantMove && isFighter(u,k=>defs[k]) && bfCount > 0 && (
        <div className="tilebtns">
          {Array.from({ length: bfCount }, (_, i) => (
            <button key={i} onClick={() => send({ type: 'game_move', iid: u.iid, bfIdx: i })}>→ BF{i + 1}</button>
          ))}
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
  const [picked,pick]=useState('');
  const current=cards.find(c=>c.iid===picked);
  const flipTimer=useRef<number>();
  useEffect(()=>()=>clearTimeout(flipTimer.current),[]);
  return (
    <div className="zone" onDragOver={e=>{
      if(isMe && e.dataTransfer.types.includes('application/x-riftroom')){e.preventDefault();e.currentTarget.dataset.drop='active'}
    }} onDragLeave={e=>delete e.currentTarget.dataset.drop} onDrop={e=>{
      delete e.currentTarget.dataset.drop;
      const data=e.dataTransfer.getData('application/x-riftroom');
      if(!isMe||!data)return;
      e.preventDefault();
      const [from,iid]=data.split(':');
      if(from!==zone && iid)send({type:'move_card',from,to:zone,iid});
    }}>
      <h4>
        {ZONE_LABELS[zone]} <span className="count">({cards.length})</span>
        <button style={{ float: 'right', padding: '0 8px', fontSize: 11 }} onClick={() => setCollapsed(!collapsed)}>{collapsed ? 'show' : 'hide'}</button>
      </h4>
      {isMe&&current&&<div className="row" style={{marginBottom:10}}>
        <button onClick={()=>{send({type:'toggle_facedown',zone,iid:picked});pick('')}}>Flip</button>
        <select aria-label="Move selected card" style={{width:'auto'}} value="" onChange={e=>{
          if(e.target.value)send({type:'move_card',iid:picked,from:zone,to:e.target.value});
          pick('');
        }}><option value="">Move to…</option>{ZONES.filter(z=>z!==zone).map(z=><option key={z} value={z}>{ZONE_LABELS[z]}</option>)}</select>
        <button onClick={()=>pick('')}>Cancel</button>
      </div>}
      <div className="cards">
        {visible.map((c) => (
          <img
            key={c.iid} tabIndex={isMe||!c.faceDown?0:undefined}
            style={picked===c.iid?{outline:'3px solid var(--accent)'}:undefined}
            onKeyDown={e=>{if(isMe&&(e.key==='Enter'||e.key===' ')){e.preventDefault();pick(c.iid)}}} data-card={c.faceDown?undefined:c.code}
            draggable={!!isMe}
            onDragStart={e=>e.dataTransfer.setData('application/x-riftroom',zone+':'+c.iid)}
            className={`cardimg ${zone !== 'battlefield' ? 'small' : ''} ${c.faceDown ? 'facedown' : ''}`}
            src={c.faceDown ? placeholderFor({name:'Hidden'}) : (c.imageUrl || placeholderFor(c))}
            title={c.faceDown?'Face down':c.name}
            alt={c.faceDown?'Face down':c.name}
            onClick={() => {
              if(!isMe)return;
              if(matchMedia('(pointer: coarse)').matches){pick(c.iid);return}
              clearTimeout(flipTimer.current);
              flipTimer.current=window.setTimeout(()=>send({type:'toggle_facedown',zone,iid:c.iid}),280);
            }}
            onDoubleClick={() => {
              if(matchMedia('(pointer: coarse)').matches||!isMe || zone==='deck' || zone==='battlefield')return;
              clearTimeout(flipTimer.current);
              send({type:'move_card',iid:c.iid,from:zone,to:'battlefield'});
            }}
            onError={(e) => { (e.target as HTMLImageElement).src = placeholderFor(c); }}
          />
        ))}
      </div>
    </div>
  );
}

const placeholderFor = (c: { name: string }): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='48' height='67'><rect width='100%' height='100%' fill='%2318273a' rx='4'/><text x='4' y='30' fill='%23e8eef6' font-size='7' font-family='sans-serif'>${c.name.slice(0, 12)}</text></svg>`)}`;
