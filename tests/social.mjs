import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bundle = await build({
  stdin: {resolveDir:process.cwd(), contents:`
    import app, {RoomDO} from './src/worker/index.ts';
    export {RoomDO};
    export default {fetch(req,env,ctx){
      env.AUTH_LIMIT={limit:async()=>({success:true})};
      env.MAIL={send:async message=>{
        if(message.to==='fail@example.test')throw Error('delivery failed');
        await env.OUTBOX.fetch('https://test.invalid/',{method:'POST',body:JSON.stringify(message)});
      }};
      return app.fetch(req,env,ctx);
    }};
  `},
  bundle: true,
  format: 'esm',
  write: false,
});
const mailbox = new Map();
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: 'test',
        modules: true,
        script: bundle.outputFiles[0].text,
        compatibilityDate: '2026-06-01',
        bindings: { COOKIE_SECRET: 'local-test-only' },
        serviceBindings: {OUTBOX:async req=>{
          const {to,text}=await req.json();
          mailbox.set(to,text.match(/\d{6}/)[0]);
          return new Response('ok');
        }},
        d1Databases: ['DB'],
        durableObjects: { ROOM: { className: 'RoomDO', useSQLite: true } },
      },
    ],
  }),
);
const api = (path, cookie = '', body, upgrade = false) =>
  mf.dispatchFetch('https://local.test/api/' + path, {
    headers: { cookie, ...(upgrade ? { upgrade: 'websocket' } : {}) },
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
  });
async function login(name) {
  const email = name + '@example.test';
  assert.deepEqual(await (await api('auth/request-code', '', { email })).json(),{ok:true,sent:true});
  const code=mailbox.get(email.toLowerCase());
  assert.match(code,/^\d{6}$/);
  assert.deepEqual(await (await api('auth/request-code', '', { email })).json(),{ok:true,sent:false});
  const res = await api('auth/verify', '', { email, code, name });
  assert.equal(res.status, 200);
  assert.equal((await api('auth/verify','',{email,code,name})).status,400);
  return res.headers.get('set-cookie').split(';')[0];
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sockets = [];
async function connect(code, who, name) {
  const deck = encodeURIComponent(JSON.stringify([{ code: 'fixture', name: name + 'Secret' }]));
  const res = await api('rooms/' + code + '/ws?name=' + name + '&deck=' + deck, who, null, true);
  if (!res.webSocket) return res.status;
  const ws = res.webSocket;
  sockets.push(ws);
  const messages = [];
  ws.addEventListener('message', (e) => messages.push(JSON.parse(e.data)));
  ws.accept();
  return { ws, messages };
}
try {
  const db = await mf.getD1Database('DB');
  for (const sql of readFileSync('schema.sql', 'utf8').split(';'))
    if (sql.trim()) await db.prepare(sql).run();
  assert.equal((await api('auth/request-code','',{email:'fail@example.test'})).status,503);
  assert.equal(await db.prepare('SELECT email FROM auth_codes').first(),null);
  const host = await login('Host'),
    guest = await login('Guest'),
    viewer = await login('Viewer');
  const rooms = async () => (await (await api('rooms', viewer)).json()).rooms;
  assert.equal((await api('rooms')).status, 401);
  const priv = await (await api('rooms', host, { name: 'Host' })).json();
  await connect(priv.code, host, 'Host');
  assert.deepEqual(await rooms(), []);
  assert.equal((await api('rooms/' + priv.code + '/watch', viewer)).status, 404);
  const { code } = await (await api('rooms', host, { name: 'Host', publicRoom: true })).json();
  const a = await connect(code, host, 'Host');
  assert.equal((await rooms())[0].seats, 1);
  const b = await connect(code, guest, 'Guest');
  assert.equal((await rooms())[0].seats, 2);
  assert.equal(await connect(code, viewer, 'Viewer'), 409);
  a.ws.send(JSON.stringify({ type: 'draw_cards', n: 1 }));
  b.ws.send(JSON.stringify({ type: 'chat_send', text: 'GG' }));
  await wait(250);
  assert(a.messages.some((m) => m.type === 'chat_sync' && m.chat.at(-1).text === 'GG'));
  assert(a.messages.some((m) => JSON.stringify(m).includes('HostSecret')));
  assert(b.messages.some((m) => m.type === 'state'));
  assert(!JSON.stringify(b.messages).includes('HostSecret'));
  const board = await (await api('rooms/' + code + '/watch', viewer)).json();
  assert.equal(board.players[0].hand, 1);
  assert(!JSON.stringify(board).includes('Secret'));
  assert(!JSON.stringify(board).includes('GG'));
  a.ws.send(JSON.stringify({ type: 'game_start' }));
  await wait(300);
  const game = b.messages.find((m) => m.type === 'game')?.game;
  assert(game);
  assert(!JSON.stringify(game).includes('HostSecret'));
  assert(JSON.stringify(game).includes('GuestSecret'));
  const publicView = await (await api('rooms/' + code + '/watch', viewer)).json();
  assert(!JSON.stringify(publicView).includes('Secret'));
  assert.equal(publicView.players.length, 2);
  a.ws.close(1000);
  await wait(400);
  assert.deepEqual(await rooms(), []);
  console.log('PASS: private rooms, public listing, seats, chat, hidden cards, watch and disconnect');
} finally {
  for (const ws of sockets) if (ws.readyState === 1) ws.close(1000);
  await mf.dispose();
}
