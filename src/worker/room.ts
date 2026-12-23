import {deadline,type Deadline} from './clock';
import {roster} from './lineup';
// RoomDO: one Durable Object instance per game room. WebSocket realtime,
// server-authoritative state, manual tabletop controls (Riftbound-style zones).
export interface CardInstance {
  iid: string; // instance id (unique per physical card in play)
  code: string; // card code, e.g. "ven-sp2-006"
  name: string;
  imageUrl?: string;
  faceDown?: boolean;
}
import { activateDrive, equip, decide, buildGame, setLegend, takeMulligan, takeChampion, readyUp, playCard, moveUnit, endTurn, passPriority, legendAbility, type GameState } from './game';
import { BOT_ID, BOT_NAME, botDeckCards, botStep, type BotLevel } from './bot';
import { cardDef } from './game';

interface RestorePoint {
  id: string;
  actor: string;
  action: string;
  requested: boolean;
  game: GameState | null;
  players?: RoomState['players'];
}

const asLevel = (v: unknown): BotLevel => (v === 'easy' || v === 'hard' ? v : 'normal');

export interface Zone { cards: CardInstance[] }

export interface PlayerState {
  id: string;
  name: string;
  online: boolean;
  isBot?: boolean;
  botLevel?: BotLevel;
  deck: Zone;
  hand: Zone;
  battlefield: Zone;
  trash: Zone;
  resources: Zone; // face-down energy stack
  legend: Zone;
}

export interface RoomState {
  mode?:string;
  publicRoom?: boolean;
  code: string;
  createdAt: number;
  hostId: string;
  players: Record<string, PlayerState>; // keyed by userId
  spectators: { id: string; name: string }[];
  log: { t: number; text: string }[];
  chat: { t: number; from: string; text: string }[];
}

export const ZONES = ['deck', 'hand', 'battlefield', 'trash', 'resources', 'legend'] as const;
export type ZoneName = (typeof ZONES)[number];

const card = (c: { code: string; name: string; imageUrl?: string }): CardInstance => ({
  iid: crypto.randomUUID(),
  code: c.code,
  name: c.name,
  ...(c.imageUrl ? { imageUrl: c.imageUrl } : {}),
});

export function forViewer(msg: unknown, viewer: string) {
  const packet = msg as { state?:RoomState; game?:GameState };
  if (!packet.state && !packet.game) return msg;
  const copy = structuredClone(packet);
  for (const p of Object.values(copy.state?.players || {})) {
    if (p.id === viewer) continue;
    for (const zone of ZONES) {
      p[zone].cards = p[zone].cards.map((c,i) =>
        zone === 'hand' || zone === 'deck' || zone === 'resources' || c.faceDown
          ? {iid:String(i), code:'', name:'Hidden card', faceDown:true} : c);
    }
  }
  for (const p of Object.values(copy.game?.players || {})) {
    if (p.userId === viewer) {
      if(copy.game?.status==='playing')for(const zone of [p.mainDeck,p.runeDeck])zone.splice(0,zone.length,...Array(zone.length).fill(null));
      continue;
    }
    delete p.preferredChampion;
    for (const zone of [p.hand,p.mainDeck,p.runeDeck]) zone.splice(0,zone.length,...Array(zone.length).fill(null));
  }
  if(copy.game?.decisions?.length){
    const q=copy.game.decisions[0];
    copy.game.decisions=[q.who===viewer?q:{...q,options:[],target:undefined}];
  }
  return copy;
}

export class RoomDO implements DurableObject {
  private undo?: RestorePoint;
  private ready: string[] = [];
  private state: RoomState | null = null;
  private game: GameState | null = null;
  private decks = new Map<string, { code: string; name: string; imageUrl?: string; preferred?:boolean }[]>(); // userId -> connected deck
  private sockets = new Map<WebSocket, { userId: string }>();
  private storage: DurableObjectStorage;

  constructor(private ctx: DurableObjectState, private env: { DB: D1Database; ROOM?: DurableObjectNamespace }) {
    this.storage = ctx.storage;
  }

  private async load(): Promise<RoomState> {
    if (!this.state) {
      this.state = (await this.storage.get<RoomState>('state')) || null;
      this.game = (await this.storage.get<GameState>('game')) || null;
      // Migrate games stored before later milestones.
      if (this.game) {
        for (const p of Object.values(this.game.players)) {
          p.championZone = p.championZone || [];
          p.base = p.base || [];
          p.legendExhausted = p.legendExhausted || false;
          for (const arr of [p.base, p.hand, p.championZone, p.trash, p.mainDeck]) {
            (arr || []).forEach((u) => { u.buffT = u.buffT || 0; u.shieldT = u.shieldT || 0; u.tankT = u.tankT || false; u.assaultT = u.assaultT || 0; u.cantMove = u.cantMove || false; });
          }
        }
        for (const bf of this.game.battlefields) bf.units.forEach((u) => { u.buffT = u.buffT || 0; u.shieldT = u.shieldT || 0; u.tankT = u.tankT || false; u.assaultT = u.assaultT || 0; u.cantMove = u.cantMove || false; });
        // Games stored before the Chain/showdown milestone lack these fields.
        this.game.chain = this.game.chain || [];
        this.game.awaiting = this.game.awaiting || [];
        this.game.showdown = this.game.showdown || null;
        this.game.spellsPlayed = this.game.spellsPlayed || {};
      }
      const decks = (await this.storage.get('decks')) as [string, { code: string; name: string; imageUrl?: string }[]][] | undefined;
      this.decks = new Map(decks || []);
      this.undo = await this.storage.get<RestorePoint>('undo');
      this.ready = await this.storage.get<string[]>('rematch') || [];
    }
    return this.state as RoomState;
  }
  private async updateClock(){
    const g=this.game;
    if(!this.state?.mode||!g)return;
    const prior=await this.storage.get<Deadline>('deadline');
    const next=deadline(g,id=>this.isOnline(id),prior);
    if(next){
      if(next!==prior)await this.storage.put('deadline',next);
      await this.storage.setAlarm(next.until);
    }else if(prior){
      await this.storage.delete('deadline');
      await this.storage.deleteAlarm();
    }
    this.broadcast({type:'clock',deadline:next||null});
  }

  async alarm(){
    await this.load();
    const g=this.game;
    if(!this.state?.mode||!g)return;
    const prior=await this.storage.get<Deadline>('deadline');
    const next=deadline(g,id=>this.isOnline(id),prior);
    if(next&&next===prior&&next.until<=Date.now()){
      const started=g.status==='playing';
      g.status='gameover';
      g.winnerId=started?Object.keys(g.players).find(id=>id!==next.who)!:null;
      g.log.push({t:Date.now(),text:g.players[next.who].name+(next.reason==='away'?' did not reconnect.':' ran out of time.')});
      await this.checkpoint();
      this.broadcastGame();
    }else if(g.status==='gameover')await this.checkpoint();
    await this.updateClock();
  }

  private async checkpoint() {
    const g=this.game,s=this.state;
    if(!s?.mode||!g)return;
    // Public board summaries only. Never store hands, choices or chat in a replay.
    const frame={turn:g.turn,active:g.players[g.activePlayer]?.name,status:g.status,
      players:Object.values(g.players).map(p=>({name:p.name,score:p.score,base:p.base.map(c=>c.name)})),
      fields:g.battlefields.map(f=>({name:f.name,units:f.units.map(u=>g.players[u.ownerId]?.name+' · '+u.name)}))};
    const key='turn:'+String(g.turn).padStart(6,'0');
    await this.storage.put({[key]:frame,game:g});
    if(g.status==='gameover'){
      await this.env.DB.prepare('UPDATE pairings SET winner=?,finished=? WHERE code=? AND finished IS NULL')
        .bind(g.winnerId,Date.now(),s.code).run();
    }
  }

  private async save(): Promise<void> {
    if (this.state) await this.storage.put('state', this.state);
    if (this.game) await this.storage.put('game', this.game);
    await this.storage.put('decks', [...this.decks]);
    await this.storage.put({undo:this.undo || null, rematch:this.ready});
  }

  private async ensureRoom(userId: string, name: string, hostDeck?: { code: string; name: string; imageUrl?: string }[]): Promise<RoomState> {
    let s = await this.load();
    if (!s) {
      s = { code: this.ctx.id.name || '', createdAt: Date.now(), hostId: userId, players: {}, spectators: [], log: [], chat: [] };
      this.state = s;
    }
    if (!s.players[userId]) {
      this.undo = undefined;
      const isHost = Object.keys(s.players).length === 0;
      if (isHost) s.hostId = userId;
      s.players[userId] = {
        id: userId, name: name || 'Player', online: true,
        deck: { cards: [] },
        hand: { cards: [] }, battlefield: { cards: [] }, trash: { cards: [] },
        resources: { cards: [] }, legend: { cards: [] },
      };
      s.log.push({ t: Date.now(), text: `${s.players[userId].name} joined the room.` });
    }
    // Load/refresh deck when the player connects with one and their zones are empty.
    const me = s.players[userId];
    if (hostDeck && hostDeck.length && me.deck.cards.length + me.hand.cards.length + me.battlefield.cards.length + me.trash.cards.length + me.resources.cards.length + me.legend.cards.length === 0) {
      me.deck.cards = hostDeck.map(card);
      s.log.push({ t: Date.now(), text: `${me.name} loaded ${me.deck.cards.length} cards into their deck.` });
    }
    await this.save();
    return s;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const isUpgrade = request.headers.get('upgrade')?.toLowerCase() === 'websocket';
    const userId = url.searchParams.get('userId') || '';
    const name = url.searchParams.get('name') || 'Player';
    let deckJson = url.searchParams.get('deck') || '';
    let deckCards: { code: string; name: string; imageUrl?: string }[] = [];
    try { deckCards = deckJson ? JSON.parse(deckJson) : []; } catch { deckCards = []; }
    // Cap deck at 200 card instances to keep snapshots light.
    deckCards = deckCards.slice(0, 200);

    if(url.pathname==='/replay'){
      const turns=await this.storage.list({prefix:'turn:'});
      return Response.json([...turns.values()],{headers:{'cache-control':'no-store'}});
    }
    if(url.pathname==='/paired'){
      await this.ctx.blockConcurrencyWhile(async()=>{
        await this.load();
        if(this.game)return;
        const q=url.searchParams;
        const seats=['a','b'].map(k=>({userId:q.get(k)!,name:q.get('n'+k)||'Player'}));
        for(const seat of seats){
          const saved=await this.env.DB.prepare('SELECT cards FROM match_decks WHERE uid=? AND code=?')
            .bind(seat.userId,q.get('code')).first<{cards:string}>();
          const deck=roster(saved?.cards);
          const room=await this.ensureRoom(seat.userId,seat.name);
          room.mode=q.get('mode')!;
          room.code=q.get('code')!;
          this.decks.set(seat.userId,deck);
        }
        this.startGame(seats);
        await this.save();
      });
    }
    const existing = await this.load();
    if (url.pathname === '/watch') {
      if (!existing?.publicRoom || !this.isOnline(existing.hostId)) {
        return Response.json({error:'This table is unavailable.'}, {status:404});
      }
      const game = this.game;
      const players = Object.values(existing.players).map(p => {
        const gp = game?.players[p.id];
        return { name:p.name, score:gp?.score, online:!!p.isBot || this.isOnline(p.id),
          hand:gp?.hand.length ?? p.hand.cards.length,
          board:gp ? gp.base.map(c=>c.name) : p.battlefield.cards.map(c=>c.faceDown?'Face down':c.name) };
      });
      const fields = game?.battlefields.map(b=>({name:b.name, units:b.units.map(c=>c.name)})) || [];
      return Response.json({players,fields,turn:game?.turn,status:game?.status || 'Freeform'}, {headers:{'cache-control':'no-store'}});
    }
    if (isUpgrade && !existing) return new Response('Room not found', {status:404});
    if (existing?.publicRoom && !existing.players[userId] &&
        (!this.isOnline(existing.hostId) || this.game || Object.keys(existing.players).length >= 2)) {
      return new Response('Room unavailable', {status:409});
    }
    const state = await this.ensureRoom(userId, name, deckCards);
    if (!isUpgrade && url.pathname === '/init' && !existing) {
      state.publicRoom = url.searchParams.get('listed') === 'true';
      state.code = url.searchParams.get('code') || state.code;
    }
    if (deckCards.length && (!this.game || !this.decks.has(userId))) this.decks.set(userId, deckCards);
    await this.save();
    await this.checkpoint();

    // Plain (non-upgrade) request: used to force-create the room; return snapshot.
    if (!isUpgrade) {
      return new Response(JSON.stringify({ ok: true, state }), {
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server, [`u:${userId}`]);
    this.sockets.set(server, { userId });
    server.serializeAttachment({ userId });

    this.broadcast({ type: 'state', state, game: this.game });
    this.syncTools();
    this.broadcastPresence();
    await this.updateClock();
    await this.publish();
    return new Response(null, { status: 101, webSocket: client });
  }

  private async publish(): Promise<void> {
    const s = this.state;
    if (!s?.publicRoom) return;
    try {
      if (!this.isOnline(s.hostId)) {
        await this.env.DB.prepare('DELETE FROM public_rooms WHERE code = ?').bind(s.code).run();
        return;
      }
      const seats = this.game ? 2 : Object.keys(s.players).length;
      await this.env.DB.prepare('INSERT OR REPLACE INTO public_rooms (code, host, seats, expires_at) VALUES (?, ?, ?, ?)')
        .bind(s.code, s.players[s.hostId].name, seats, Date.now()+90000).run();
    } catch {
      this.broadcast({type:'error',message:'Public listing unavailable. Share your room code instead.'});
    }
  }

  private syncTools() {
    const undo = this.undo;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const uid = this.userIdFor(ws);
      const finished = this.game?.status === 'gameover' && this.game.players[uid];
      ws.send(JSON.stringify({
        type:'table_tools',
        undo:undo && {id:undo.id, actor:undo.actor, action:undo.action, requested:undo.requested},
        ready:this.ready,
        deck:finished ? this.decks.get(uid)?.map((c,index)=>({...c,index})).filter(c=>
          !['Rune','Legend','Battlefield','Token'].includes(cardDef(c.code)?.type || '')) : undefined,
      }));
    }
  }

  private broadcast(msg: unknown, except?: WebSocket): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws !== except && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(forViewer(msg,this.userIdFor(ws))));
    }
  }

  private snapshot(): unknown {
    return { type: 'state', state: this.state };
  }

  private broadcastPresence(): void {
    if (!this.state) return;
    this.broadcast({
      type: 'presence_snapshot',
      players: Object.values(this.state.players).map((p) => ({ id: p.id, name: p.name, online: this.isOnline(p.id) })),
    });
  }

  /** Identify the authenticated user behind a socket, surviving DO eviction
   * (sockets map is rebuilt from the connection tag on wake). */
  private userIdFor(ws: WebSocket): string {
    const known = this.sockets.get(ws);
    if (known?.userId) return known.userId;
    for (const pid of Object.keys(this.state?.players || {})) {
      if (this.ctx.getWebSockets(`u:${pid}`).includes(ws)) {
        this.sockets.set(ws, { userId: pid });
        return pid;
      }
    }
    return '';
  }

  private isOnline(userId: string): boolean {
    return this.ctx.getWebSockets(`u:${userId}`).some(ws=>ws.readyState === WebSocket.OPEN);
  }

  private pushLog(text: string): void {
    this.state?.log.push({ t: Date.now(), text });
    if (this.state && this.state.log.length > 100) this.state.log.splice(0, this.state.log.length - 100);
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    let msg: { type: string; [k: string]: unknown };
    try { msg = JSON.parse(message); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;
    // Load state FIRST: on a hibernation wake, userIdFor's tag lookup needs
    // the player list, which lives in stored state.
    const s = this.state || (await this.load());
    const userId = this.userIdFor(ws);
    if (!s) return;
    const me = s.players[userId];
    if (!me) return;
    if(s.mode){
      if(msg.type==='concede' && this.game && this.game.status!=='gameover'){
        const opponent=Object.keys(this.game.players).find(id=>id!==userId)!;
        this.game.winnerId=this.game.status==='playing'?opponent:null;
        this.game.status='gameover';
        this.game.log.push({t:Date.now(),text:me.name+' conceded.'});
        await this.checkpoint();
        await this.updateClock();
        this.broadcastGame();
        return;
      }
      if(!['chat_send','ping','game_champion','game_mulligan','game_ready','game_play','game_equip','game_drive','game_move','game_pass','game_end_turn','game_decide','game_legend_ability'].includes(msg.type)
        || this.game?.status==='gameover')return;
      if(msg.type==='game_ready'&&!this.game?.players[userId].championZone.length)
        return this.replyErr(ws,'Select a champion first.');
    }
    if (msg.type === 'undo') {
      const point = this.undo;
      if (!point || point.id !== msg.id) return this.replyErr(ws,'This action is no longer available.');
      if (msg.choice === 'request' && point.actor === userId && !point.requested && Object.keys(s.players).every(id=>this.isOnline(id))) {
        point.requested = true;
      } else if (point.requested && msg.choice === 'decline') {
        point.requested = false;
        this.pushLog(me.name+' declined or cancelled the undo.');
      } else if (point.requested && msg.choice === 'approve' && point.actor !== userId) {
        if (point.players) s.players = point.players;
        this.game = point.game;
        this.undo = undefined;
        this.pushLog(me.name+' approved undo of '+point.action+'.');
      } else return;
      this.broadcast({type:'state',state:s,game:this.game});
      this.syncTools();
      await this.save();
      return;
    }
    if (msg.type === 'rematch_ready') {
      const deck=this.decks.get(userId);
      if (!deck || this.game?.status !== 'gameover' || !this.game.players[userId] || this.ready.includes(userId)) return;
      const swaps=msg.swaps;
      if (!Array.isArray(swaps) || swaps.length>deck.length) return;
      const next=deck.slice();
      const used=new Set<number>();
      for (const swap of swaps) {
        const index=swap?.index;
        if (['Rune','Legend','Battlefield','Token'].includes(cardDef(deck[index]?.code)?.type || ''))
          return this.replyErr(ws,'Only main-deck slots can be swapped.');
        const card=cardDef(swap?.code);
        if (!Number.isInteger(index) || !deck[index] || used.has(index) || !card || !['Unit','Spell','Gear'].includes(card.type))
          return this.replyErr(ws,'Choose a different card for each swap.');
        used.add(index);
        next[index]={code:card.code,name:card.name,imageUrl:card.imageUrl};
      }
      this.decks.set(userId,next);
      this.ready.push(userId);
      this.pushLog(me.name+' is ready for a rematch.');
      this.broadcast(this.snapshot());
      this.syncTools();
      await this.save();
      return;
    }
    if (msg.type === 'game_start' && this.game?.status === 'gameover') {
      const humans=Object.keys(this.game.players).filter(id=>id!==BOT_ID);
      if(!humans.every(id=>this.ready.includes(id) && this.isOnline(id)))
        return this.replyErr(ws,'Wait for all players to confirm their decks.');
    }
    if (msg.type === 'listing_refresh') {
      if (s.publicRoom && userId === s.hostId) await this.publish();
      return;
    }
    if (s.publicRoom && msg.type === 'game_add_bot') {
      this.replyErr(ws, 'Use a private room for bot matches.'); return;
    }
    if (s.publicRoom && msg.type === 'game_start' && (userId !== s.hostId || (this.game && this.game.status !== 'gameover') || this.gamePlayers().length !== 2)) {
      this.replyErr(ws,'The host can start when both players have a deck.'); return;
    }

    const freeform = ['move_card','draw_cards','mulligan','shuffle_zone','toggle_facedown','create_token','reset_board'];
    const isMove = freeform.includes(msg.type) || msg.type.startsWith('game_');
    if (this.game && freeform.includes(msg.type)) return;
    if (this.undo?.requested && isMove) return this.replyErr(ws,'Resolve the undo request first.');
    const humans = Object.values(s.players);
    const canUndo = !s.mode && isMove && humans.length===2 && humans.every(p=>!p.isBot && this.isOnline(p.id))
      && (freeform.includes(msg.type) || (this.game?.status==='playing' && ['game_play','game_equip','game_drive','game_move','game_legend_ability','game_pass','game_end_turn'].includes(msg.type)));
    const before: RestorePoint | undefined = canUndo ? {
      id:crypto.randomUUID(),actor:userId,action:msg.type.replace(/^game_/,'').replaceAll('_',' '),
      requested:false,game:structuredClone(this.game),players:this.game?undefined:structuredClone(s.players),
    } : undefined;
    const moveCard = (cardIid: string, from: ZoneName, to: ZoneName, faceDown?: boolean, toIndex?: number): boolean => {
      const src = me[from];
      const idx = src.cards.findIndex((c) => c.iid === cardIid);
      if (idx === -1) return false;
      const [c] = src.cards.splice(idx, 1);
      if (faceDown !== undefined) c.faceDown = faceDown;
      const dst = me[to];
      const at = toIndex === undefined || toIndex < 0 || toIndex > dst.cards.length ? dst.cards.length : toIndex;
      dst.cards.splice(at, 0, c);
      return true;
    };

    try {
    switch (msg.type) {
      case 'chat_send': {
        const text = String(msg.text || '').slice(0, 300).trim();
        if (!text) return;
        s.chat.push({ t: Date.now(), from: me.name, text });
        if (s.chat.length > 200) s.chat.splice(0, s.chat.length - 200);
        this.broadcast({ type: 'chat_sync', chat: s.chat });
        break;
      }
      case 'draw_cards': {
        const n = Math.min(Number(msg.n) || 1, 20);
        const drawn: string[] = [];
        for (let i = 0; i < n; i++) {
          if (!me.deck.cards.length) break;
          const c = me.deck.cards.pop() as CardInstance; // top of deck = end of array
          me.hand.cards.push(c);
          drawn.push(c.name);
        }
        this.pushLog(`${me.name} drew ${drawn.length} card${drawn.length === 1 ? '' : 's'}.`);
        this.broadcast(this.snapshot());
        break;
      }
      case 'move_card': {
        const from = String(msg.from) as ZoneName;
        const to = String(msg.to) as ZoneName;
        if (!ZONES.includes(from) || !ZONES.includes(to)) return;
        const ok = moveCard(String(msg.iid), from, to, msg.faceDown === undefined ? undefined : Boolean(msg.faceDown));
        if (ok) {
          this.pushLog(`${me.name} moved a card ${from} → ${to}.`);
          this.broadcast(this.snapshot());
        }
        break;
      }
      case 'shuffle_zone': {
        const zone = String(msg.zone) as ZoneName;
        if (!ZONES.includes(zone)) return;
        const cards = me[zone].cards;
        for (let i = cards.length - 1; i > 0; i--) {
          const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
          [cards[i], cards[j]] = [cards[j], cards[i]];
        }
        this.pushLog(`${me.name} shuffled their ${zone}.`);
        this.broadcast(this.snapshot());
        break;
      }
      case 'mulligan': {
        const n = Number(msg.n) || me.hand.cards.length;
        const back = me.hand.cards.splice(0, Math.min(n, me.hand.cards.length));
        me.deck.cards.unshift(...back); // shuffle-in happens client-side via shuffle_zone
        this.pushLog(`${me.name} returned ${back.length} card${back.length === 1 ? '' : 's'} to their deck (mulligan).`);
        this.broadcast(this.snapshot());
        break;
      }
      case 'create_token': {
        const name = String(msg.name || 'Token').slice(0, 40);
        const count = Math.min(Math.max(Number(msg.count) || 1, 1), 10);
        for (let i = 0; i < count; i++) me.battlefield.cards.push(card({ code: 'token', name }));
        this.pushLog(`${me.name} created ${count}× ${name}.`);
        this.broadcast(this.snapshot());
        break;
      }
      case 'roll': {
        const sides = Math.min(Math.max(Number(msg.sides) || 6, 2), 100);
        const roll = 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % sides);
        this.pushLog(`${me.name} rolled a d${sides}: ${roll}.`);
        this.broadcast(this.snapshot());
        break;
      }
      case 'toggle_facedown': {
        const zone = String(msg.zone) as ZoneName;
        const c = me[zone]?.cards.find((x) => x.iid === String(msg.iid));
        if (c) {
          c.faceDown = !c.faceDown;
          this.pushLog(me.name+' flipped a card in '+zone+'.');
          this.broadcast(this.snapshot());
        }
        break;
      }
      case 'reset_board': {
        const deckCards = me.deck.cards.length + me.hand.cards.length + me.battlefield.cards.length + me.trash.cards.length + me.resources.cards.length + me.legend.cards.length;
        if (deckCards === 0) return;
        const base = me.deck.cards.length ? me.deck.cards : me.battlefield.cards; // rebuild from whatever is biggest is overkill; MVP: return everything to deck
        void base;
        // Return all cards to deck
        me.deck.cards = [...me.deck.cards, ...me.hand.cards, ...me.battlefield.cards, ...me.trash.cards, ...me.resources.cards, ...me.legend.cards];
        me.hand = { cards: [] }; me.battlefield = { cards: [] }; me.trash = { cards: [] }; me.resources = { cards: [] }; me.legend = { cards: [] };
        this.pushLog(`${me.name} reset their board (${me.deck.cards.length} cards to deck).`);
        this.broadcast(this.snapshot());
        break;
      }
      case 'ping': {
        ws.send(JSON.stringify({ type: 'pong' }));
        break;
      }
      // ---- Riftbound game (rules engine) ----
      case 'game_start': {
        // Always rebuilds the table (acts as reset) with every connected player who has a deck.
        await this.load();
        const players = [...this.gamePlayers()];
        if (!players.length) { ws.send(JSON.stringify({ type: 'error', message: 'Connect with a deck first (select one in the lobby).' })); break; }
        this.startGame(players);
        break;
      }
      case 'game_add_bot': {
        await this.load();
        if (!s) break;
        if (this.game?.status === 'playing') { this.replyErr(ws, 'Finish the current game first (or restart it) to add a bot.'); break; }
        if (s.players[BOT_ID]) { this.replyErr(ws, 'Riftbot is already in this room.'); break; }
        const level = asLevel(msg.level);
        s.players[BOT_ID] = {
          id: BOT_ID, name: BOT_NAME[level], online: true, isBot: true, botLevel: level,
          deck: { cards: botDeckCards(level).map((c) => ({ iid: crypto.randomUUID(), ...c })) },
          hand: { cards: [] }, battlefield: { cards: [] }, trash: { cards: [] }, resources: { cards: [] }, legend: { cards: [] },
        };
        this.decks.set(BOT_ID, botDeckCards(level));
        this.pushLog(`${BOT_NAME[level]} (level: ${level}) joins as a bot opponent.`);
        this.broadcast(this.snapshot());
        // One click: seed the bot into a fresh game immediately.
        const seats = this.gamePlayers();
        if (seats.length < 2) { this.replyErr(ws, 'Select a deck in the lobby first — the bot needs an opponent.'); break; }
        this.startGame(seats);
        break;
      }
      case 'game_legend': {
        const err = this.game && setLegend(this.game, userId, String(msg.code || ''));
        this.replyErr(ws, err);
        if (!err) this.commitGame();
        break;
      }
      case 'game_champion': {
        const err = this.game && takeChampion(this.game, userId, String(msg.code || ''));
        this.replyErr(ws, err);
        if (!err) this.commitGame();
        break;
      }
      case 'game_mulligan': {
        const err = this.game && takeMulligan(this.game, userId, (Array.isArray(msg.iids) ? msg.iids : []).map(String));
        this.replyErr(ws, err);
        if (!err) this.commitGame();
        break;
      }
      case 'game_ready': {
        const err = this.game && readyUp(this.game, userId);
        this.replyErr(ws, err);
        if (!err) this.commitGame();
        break;
      }
      case 'game_decide': {
        const err=this.game&&decide(this.game,userId,String(msg.key),Array.isArray(msg.ids)?msg.ids.slice(0,3).map(String):[]);
        this.replyErr(ws,err);if(!err)this.commitGame();break;
      }
      case 'game_drive': {
        const err = this.game && activateDrive(this.game, userId, String(msg.iid));
        this.replyErr(ws,err);
        if(!err)this.commitGame();
        break;
      }
      case 'game_equip': {
        const err = this.game && equip(this.game, userId, String(msg.iid), String(msg.targetIid),
          Array.isArray(msg.selected) ? msg.selected.slice(0,3).map(String) : []);
        this.replyErr(ws, err);
        if (!err) this.commitGame();
        break;
      }
      case 'game_play': {
        const err = this.game && playCard(this.game, userId, String(msg.iid || ''), msg.bfIdx === undefined || msg.bfIdx === null ? null : Number(msg.bfIdx), msg.targetIid ? String(msg.targetIid) : null, msg.addCostIid ? String(msg.addCostIid) : null, msg.discardIid ? String(msg.discardIid) : null, Array.isArray(msg.selected)?msg.selected.slice(0,5).map(String):[],Number(msg.amount??0));
        this.replyErr(ws, err);
        if (!err) this.commitGame();
        break;
      }
      case 'game_pass': {
        const err = this.game && passPriority(this.game, userId);
        this.replyErr(ws, err);
        if (!err) this.commitGame();
        break;
      }
      case 'game_legend_ability': {
        const err = this.game && legendAbility(this.game, userId, msg.targetIid ? String(msg.targetIid) : null, msg.discardIid ? String(msg.discardIid) : null);
        this.replyErr(ws, err);
        if (!err) this.commitGame();
        break;
      }
      case 'game_move': {
        const err = this.game && moveUnit(this.game, userId, String(msg.iid || ''), msg.bfIdx === undefined || msg.bfIdx === null ? null : Number(msg.bfIdx));
        this.replyErr(ws, err);
        if (!err) this.commitGame();
        break;
      }
      case 'game_end_turn': {
        const err = this.game && endTurn(this.game, userId);
        this.replyErr(ws, err);
        if (!err) this.commitGame();
        break;
      }
      default:
        break;
    }
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      if (this.game) { this.game.log.push({ t: Date.now(), text: `[do-error] ${msg.type}: ${text}` }); this.commitGame(); }
      try { ws.send(JSON.stringify({ type: 'error', message: text })); } catch { /* ignore */ }
    }
    if (isMove) {
      if (!before || this.game?.status==='gameover') this.undo=undefined;
      else if (before.game ? JSON.stringify(before.game)!==JSON.stringify(this.game) :
        JSON.stringify(before.players)!==JSON.stringify(s.players)) this.undo=before;
      this.syncTools();
    }
    await this.save();
    if(isMove){await this.checkpoint();await this.updateClock()}
  }

  private socketsMapUsernames(): { userId: string; name: string }[] {
    const out = new Map<string, { userId: string; name: string }>();
    for (const ws of this.ctx.getWebSockets()) {
      const uid = this.userIdFor(ws);
      if (uid && this.state?.players[uid]) {
        out.set(uid, { userId: uid, name: this.state.players[uid].name });
      }
    }
    return [...out.values()];
  }
  private log(text: string): void {
    this.state?.log.push({ t: Date.now(), text });
    if (this.state && this.state.log.length > 150) this.state.log.splice(0, this.state.log.length - 150);
  }
  private replyErr(ws: WebSocket, err: string | null | false | GameState): void {
    if (typeof err === 'string' && err) {
      ws.send(JSON.stringify({ type: 'error', message: err }));
    }
  }
  private broadcastGame(): void {
    if (this.game) this.broadcast({ type: 'game', game: this.game });
  }

  /** Everyone who can sit at the Riftbound table: connected humans with a deck + bots in the roster. */
  private gamePlayers(): { userId: string; name: string }[] {
    const humans = this.socketsMapUsernames().filter((p) => (this.decks.get(p.userId) || []).length > 0);
    const bots = Object.values(this.state?.players || {})
      .filter((p) => p.isBot)
      .map((p) => ({ userId: p.id, name: p.name }));
    return [...humans, ...bots];
  }

  /** Rebuild the table (also acts as reset) and seed the bot's setup moves. */
  private startGame(players: { userId: string; name: string }[]): void {
    this.ready=[];
    this.undo=undefined;
    const deckFor = (uid: string) => (this.decks.get(uid) || []).map((c) => ({ iid: crypto.randomUUID(), code: c.code, name: c.name, ...(c.preferred===true?{preferred:true}:{}), ...(c.imageUrl ? { imageUrl: c.imageUrl } : {}) }));
    this.game = buildGame(players.map((p) => ({ userId: p.userId, name: p.name, deckCards: deckFor(p.userId) })));
    this.log(`Game started with ${players.length} player(s): ${players.map((p) => p.name).join(' vs ')}. Pick a Legend, mulligan, then ready up.`);
    this.broadcast(this.snapshot());
    this.commitGame();
  }

  /** Let the bot catch up (one action per loop) before pushing the final state to clients. */
  private commitGame(): void {
    if (this.game) {
      const level = asLevel(this.state?.players[BOT_ID]?.botLevel);
      for (let i = 0; i < 15; i++) {
        if (!botStep(this.game, level)) break;
      }
    }
    this.broadcastGame();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.load();
    this.sockets.delete(ws);
    if (this.undo?.requested) {
      this.undo.requested=false;
      this.syncTools();
      await this.save();
    }
    this.broadcastPresence();
    await this.updateClock();
    await this.publish();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }
}
