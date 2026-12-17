// Tiny API + WebSocket client.
export interface User { id: string; email: string; name: string }
export interface DeckCard { preferred?: boolean; code: string; name: string; fullName?: string; imageUrl?: string; count: number }
export interface Deck { id: string; name: string; cards: DeckCard[]; sideboard?: DeckCard[] }

const j = async (r: Response) => {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error || `HTTP ${r.status}`);
  return d;
};

export const api = {
  me: () => fetch('/api/auth/me').then(j) as Promise<{ user: User | null }>,
  requestCode: (email: string) =>
    fetch('/api/auth/request-code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }).then(j),
  verify: (email: string, code: string, name: string) =>
    fetch('/api/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code, name }) }).then(j) as Promise<{ ok: boolean; user: User }>,
  logout: () => fetch('/api/auth/logout', { method: 'POST' }).then(j),
  setName: (name: string) => fetch('/api/auth/name', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).then(j),
  createRoom: (name: string, publicRoom=false) =>
    fetch('/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, publicRoom }) }).then(j) as Promise<{ ok: boolean; code: string }>,
  rooms: () => fetch('/api/rooms').then(j) as Promise<{rooms:{code:string;host:string;seats:number}[]}>,
  watch: (code:string) => fetch('/api/rooms/'+code+'/watch').then(j) as Promise<{
    status:string;turn?:number;players:{name:string;hand:number;online:boolean;score?:number;board:string[]}[];
    fields:{name:string;units:string[]}[];
  }>,
  getRoom: (code: string) => fetch(`/api/rooms/${code}`).then(j) as Promise<{ ok: boolean; room: { code: string; host_user_id: string } }>,
  decks: () => fetch('/api/decks').then(j) as Promise<{ decks: Deck[] }>,
  deleteDeck: (id: string) =>
    fetch('/api/decks/' + encodeURIComponent(id), { method: 'DELETE' }).then(j) as Promise<{ ok: true }>,
  saveDeck: (name: string, cards: DeckCard[], rawText: string, id?: string, sideboard?: DeckCard[]) =>
    fetch('/api/decks', { method: id ? 'PUT' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, name, cards, rawText, sideboard }) }).then(j) as Promise<{ ok: true; deck: Deck }>,
};

export const roomWsUrl = (code: string, name: string, deck: DeckCard[] | null): string => {
  const q = new URLSearchParams({ name });
  if (deck) q.set('deck', JSON.stringify(deck.flatMap((c) => Array.from({ length: c.count }, (_, i) => ({ code: c.code, name: c.name, imageUrl: c.imageUrl, ...(c.preferred && i===0 ? {preferred:true} : {}) })))));
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/api/rooms/${code}/ws?${q}`;
};
