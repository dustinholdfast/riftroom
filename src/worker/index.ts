import { readSavedDeck } from './savedDeck';
import { importStarfoil } from "./starfoil";
import {quick} from './quick';
// Riftground Worker: API routes + static assets + WebSocket upgrade to RoomDO.
import { json, roomCode, getCookie, sha256hex } from './util';
import { requestCode, verifyCode, me as meHandler, logout, updateName, currentUser, type Env } from './auth';
import { RoomDO } from './room';

export { RoomDO };
export type { Env };

const CORS_OK = { 'access-control-allow-origin': '*' };

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    if (path.startsWith('/api/')) {
      if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_OK });

      if (path === "/api/starfoil" && method === "POST") return importStarfoil(request, env);
      // --- auth ---
      if (path === '/api/auth/request-code' && method === 'POST') return requestCode(env, request);
      if (path === '/api/auth/verify' && method === 'POST') return verifyCode(env, request);
      if (path === '/api/auth/me' && method === 'GET') return meHandler(env, request);
      if (path === '/api/auth/logout' && method === 'POST') return logout(env, request);
      if (path === '/api/auth/name' && method === 'POST') return updateName(env, request);

      if(path.startsWith('/api/play'))return quick(request,env,path);
      // --- rooms ---
      if (path === '/api/rooms' && method === 'GET') {
        if (!await currentUser(env, request)) return json({ error: 'Not signed in.' }, 401);
        const { results } = await env.DB.prepare(
          'SELECT code, host, seats FROM public_rooms WHERE expires_at > ? ORDER BY seats, expires_at DESC LIMIT 50'
        ).bind(Date.now()).all();
        return json({ rooms: results }, 200, { 'cache-control': 'no-store' });
      }
      const watch = path.match(/^\/api\/rooms\/([A-Z2-9]{6})\/watch$/);
      if (watch && method === 'GET') {
        if (!await currentUser(env, request)) return json({ error: 'Not signed in.' }, 401);
        return env.ROOM.get(env.ROOM.idFromName(watch[1])).fetch('https://room/watch');
      }
      if (path === '/api/rooms' && method === 'POST') {
        const u = await currentUser(env, request);
        if (!u) return json({ error: 'Not signed in.' }, 401);
        const body = (await request.json().catch(() => ({}))) as { name?: string; publicRoom?: boolean };
        const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 32) : u.display_name || 'Host';
        const code = roomCode();
        // Force-create the DO instance with a stable name so the code is the room key.
        const id = env.ROOM.idFromName(code);
        const result = await env.DB.prepare('INSERT OR IGNORE INTO rooms_meta (code, host_user_id, created_at) VALUES (?, ?, ?)').bind(code, u.id, Date.now()).run();
        if (!result.meta.changes) return json({ error: 'Please try creating the room again.' }, 409);
        if (body.publicRoom === true) {
          await env.DB.prepare('DELETE FROM public_rooms WHERE expires_at <= ?').bind(Date.now()).run();
        }
        await env.ROOM.get(id).fetch(`https://room/init?code=${code}&listed=${body.publicRoom === true}&userId=${u.id}&name=${encodeURIComponent(name)}`);
        return json({ ok: true, code });
      }

      // WebSocket: /api/rooms/:code/ws?userId=..&name=..&deck=[{code,name,imageUrl}]
      let m = path.match(/^\/api\/rooms\/([A-Z2-9]{6})\/ws$/);
      if (m && method === 'GET' && request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
        const u = await currentUser(env, request);
        if (!u) return json({ error: 'Not signed in.' }, 401);
        const code = m[1];
        const id = env.ROOM.idFromName(code);
        const pair=await env.DB.prepare('SELECT mode,a,b,ua.display_name na,ub.display_name nb FROM pairings JOIN users ua ON a=ua.id JOIN users ub ON b=ub.id WHERE code=?').bind(code).first<{mode:string;a:string;b:string;na:string;nb:string}>();
        if(pair){
          if(u.id!==pair.a&&u.id!==pair.b)return json({error:'Reserved seats.'},403);
          const params=new URLSearchParams({...pair,code,userId:u.id});
          return env.ROOM.get(id).fetch('https://room/paired?'+params,request);
        }
        const deckParam = url.searchParams.get('deck') || '[]';
        const wsUrl = `https://room/?userId=${encodeURIComponent(u.id)}&name=${encodeURIComponent(url.searchParams.get('name') || u.display_name || 'Player')}&deck=${encodeURIComponent(deckParam)}`;
        return env.ROOM.get(id).fetch(wsUrl, request);
      }

      // Room snapshot over HTTP (no WS yet)
      m = path.match(/^\/api\/rooms\/([A-Z2-9]{6})$/);
      if (m && method === 'GET') {
        const row = await env.DB.prepare('SELECT code, host_user_id, created_at FROM rooms_meta WHERE code = ?').bind(m[1]).first();
        if (!row) return json({ error: 'Room not found.' }, 404);
        return json({ ok: true, room: row });
      }

      // --- decks ---
      const deckPath = path.match(/^\/api\/decks\/([a-zA-Z0-9_-]+)$/);
      if (deckPath && method === 'DELETE') {
        const u = await currentUser(env, request);
        if (!u) return json({ error: 'Not signed in.' }, 401);
        // Match snapshots are independent of the saved deck.
        const result = await env.DB.prepare('DELETE FROM decks WHERE id = ? AND user_id = ?')
          .bind(deckPath[1], u.id).run();
        if (!result.meta.changes) return json({ error: 'Deck not found. Refresh your deck list.' }, 404);
        return json({ ok: true });
      }
      if (path === '/api/decks' && method === 'GET') {
        const u = await currentUser(env, request);
        if (!u) return json({ error: 'Not signed in.' }, 401);
        const { results } = await env.DB.prepare('SELECT id, name, cards_json, created_at FROM decks WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').bind(u.id).all<{ id: string; name: string; cards_json: string; created_at: number }>();
        return json({ decks: (results || []).map((r) => ({ id: r.id, name: r.name, ...readSavedDeck(r.cards_json), createdAt: r.created_at })) });
      }
      if (path === '/api/decks' && (method === 'POST' || method === 'PUT')) {
        const u = await currentUser(env, request);
        if (!u) return json({ error: 'Not signed in.' }, 401);
        const body = (await request.json().catch(() => ({}))) as { id?: string; name?: string; cards?: { code: string; name: string; count?: number; imageUrl?: string }[]; rawText?: string; sideboard?: unknown[] };
        const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : 'Imported deck';
        if (method === 'PUT' && (!body.id || typeof body.id !== 'string')) return json({ error: 'Missing deck ID.' }, 400);
        const list = Array.isArray(body.cards) ? body.cards.slice(0, 200) : [];
        if (!list.length) return json({ error: 'Deck is empty.' }, 400);
        const sideboard = body.sideboard;
        if (sideboard !== undefined && (!Array.isArray(sideboard) || sideboard.length > 200 ||
          sideboard.some((row:any) => !row || typeof row.code !== 'string' || typeof row.name !== 'string' ||
            !Number.isInteger(row.count) || row.count < 1 || row.count > 99)))
          return json({ error: 'Review the sideboard cards.' }, 400);
        const saved = sideboard?.length ? { cards: list, sideboard } : { cards: list };
        const stored = JSON.stringify(sideboard?.length ? saved : list);
        if (method === 'PUT') {
          const result = await env.DB.prepare('UPDATE decks SET name = ?, cards_json = ?, raw_text = ? WHERE id = ? AND user_id = ?')
            .bind(name, stored, typeof body.rawText === 'string' ? body.rawText.slice(0, 4000) : null, body.id, u.id).run();
          if (!result.meta.changes) return json({ error: 'Deck not found.' }, 404);
          return json({ ok: true, deck: { id: body.id, name, ...saved } });
        }
        const id = crypto.randomUUID();
        await env.DB.prepare('INSERT INTO decks (id, user_id, name, cards_json, raw_text, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(id, u.id, name, stored, typeof body.rawText === 'string' ? body.rawText.slice(0, 4000) : null, Date.now()).run();
        return json({ ok: true, deck: { id, name, ...saved } });
      }

      return json({ error: 'Not found.' }, 404);
    }

    // Static assets (SPA)
    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status !== 404) return assetResponse;
    return env.ASSETS.fetch(new Request(new URL('/', url.origin).toString()));
  },
};
