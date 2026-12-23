import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bundle = await build({
  stdin: {resolveDir:process.cwd(), contents:`
    import app, {RoomDO as Table} from './src/worker/index.ts';
    export class RoomDO extends Table {
      async webSocketMessage(ws,msg) {
        if(msg==='fixture:timeout'){
          const old=await this.storage.get('deadline');
          await this.storage.put('deadline',{...old,until:Date.now()-1});
          await this.alarm();return;
        }
        if(msg==='fixture:equipment'){
          const id=this.userIdFor(ws);
          const make=(code,iid)=>({code,iid,name:iid,ownerId:id,damage:0,buffT:0,exhausted:false});
          Object.assign(this.game,{status:'playing',phase:'main',activePlayer:id});
          this.game.players[id].base.push(make('sfd-022-221','sword'));
          this.game.players[id].hand.push(make('sfd-099-221','veteran'));
          this.game.players[id].runesBoard=Array.from({length:4},(_,i)=>({iid:'r'+i,code:'ogn-007-298',name:'Fury',domain:'Fury',exhausted:false}));
          this.game.battlefields[0].units.push(make('ogn-052-298','wearer'));
          this.broadcastGame();await this.save();return;
        }
        if(msg==='fixture:choice'){
          const who=this.userIdFor(ws);
          this.game.status='playing';
          this.game.decisions=[{key:'test-prompt',who,action:'retrieve',source:who,prompt:'Choose a card',options:[{id:'skip',label:'PrivateChoice'}],count:1}];
          this.broadcastGame();
          await this.save();
          return;
        }
        if (msg==='fixture:finish') {
          this.game.status='gameover';
          this.broadcastGame();
          this.syncTools();
          await this.save();
          return;
        }
        return super.webSocketMessage(ws,msg);
      }
    }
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
  const rune = JSON.parse(readFileSync('data/cards.json','utf8')).find(c=>c.type==='Rune');
  const deck = encodeURIComponent(JSON.stringify([{code:rune.code,name:rune.name},{ code: 'fixture', name: name + 'Secret' }]));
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
  const catalog=JSON.parse(readFileSync('data/cards.json','utf8'));
  const rows=['Eye of Twilight','Shen, Kinkou','Stalwart Poro'].map((name,i)=>{
    const c=catalog.find(c=>c.fullName===name||c.name===name);
    return {code:c.code,name:c.name,count:[1,1,4][i]};
  });
  rows[1].preferred=true;
  const sideboard=[{...rows[2],count:1}];
  const saved=await (await api('decks',viewer,{name:'Training',cards:rows,sideboard})).json();
  const reopened=(await (await api('decks',viewer)).json()).decks.find(d=>d.id===saved.deck.id);
  assert.deepEqual(reopened.sideboard,sideboard);
  assert.deepEqual(reopened.cards,rows);
  assert.equal(reopened.cards[1].preferred,true);
  assert.equal((await api('play',host,{mode:'casual',deckId:saved.deck.id})).status,404);
  assert.equal((await api('play',viewer,{mode:'ranked',deckId:saved.deck.id})).status,400);
  const queue=async (cookie,mode)=>(await api('play',cookie,{mode})).json();
  assert.equal((await api('play','',{mode:'casual'})).status,401);
  assert.equal((await queue(host,'ranked')).waiting,true);
  assert.equal((await (await api('play',viewer,{mode:'casual',deckId:saved.deck.id})).json()).waiting,true);
  const remove = cookie => mf.dispatchFetch('https://local.test/api/decks/'+saved.deck.id,
    {method:'DELETE',headers:{cookie}});
  assert.equal((await remove('')).status,401);
  assert.equal((await remove(host)).status,404);
  const copy=await (await api('decks',viewer,{name:'Training',cards:rows})).json();
  assert.equal((await remove(viewer)).status,200);
  assert.equal((await remove(viewer)).status,404);
  const left=await (await api('decks',viewer)).json();
  assert.deepEqual(left.decks.map(d=>d.id),[copy.deck.id]);
  console.log('PASS: deck deletion requires ownership and preserves other decks with the same name');
  // Matchmaking below uses the saved snapshot even after the original is gone.
  const pair=await queue(guest,'ranked');
  assert(pair.code);
  assert.equal((await queue(host,'ranked')).code,pair.code);
  assert.equal(await connect(pair.code,viewer,'Viewer'),403);
  const [one,two]=await Promise.all([connect(pair.code,host,'Host'),connect(pair.code,guest,'Guest')]);
  await wait(200);
  const first=one.messages.find(m=>m.type==='state');
  assert.equal(first.state.mode,'ranked');
  assert.equal(first.game.status,'setup');
  for(const seat of [one,two]){
    const own=Object.values(seat.messages.find(m=>m.type==='state').game.players).find(p=>p.mainDeck[0]);
    const shen=own.mainDeck.find(c=>c.name==='Shen');
    seat.ws.send(JSON.stringify({type:'game_champion',code:shen.code}));
    seat.ws.send(JSON.stringify({type:'game_ready'}));
  }
  await wait(300);
  assert.equal(two.messages.filter(m=>m.type==='game').at(-1).game.status,'playing');
  one.ws.close(1000);
  const renewed=await connect(pair.code,host,'Host');
  await wait(130);
  assert.equal(renewed.messages.find(m=>m.type==='state').game.status,'playing');
  renewed.ws.send(JSON.stringify({type:'concede'}));
  await wait(150);
  two.ws.send(JSON.stringify({type:'concede'}));
  await wait(150);
  const profile=await (await api('play',guest)).json();
  assert.equal(profile.stats.points,1016);
  assert.equal(profile.stats.games,1);
  assert.equal(profile.leaders[0].points,1016);
  assert.equal((await api('play/'+pair.code,viewer)).status,404);
  const replay=await (await api('play/'+pair.code,host)).json();
  assert.equal(replay.at(-1).status,'gameover');
  assert(!JSON.stringify(replay).includes('mainDeck'));
  const casual=await queue(host,'casual');
  assert.equal(casual.code,(await queue(viewer,'casual')).code);
  const training=await connect(casual.code,viewer,'Viewer');
  await wait(160);
  const snapshot=training.messages.find(m=>m.type==='state').game;
  const player=Object.values(snapshot.players).find(p=>p.mainDeck[0]);
  assert.equal(player.mainDeck.length,5);
  assert.equal(player.preferredChampion,rows[1].code);
  assert.equal(player.championZone.length,0);
  assert.equal(training.messages.find(m=>m.type==='clock').deadline.reason,'away');
  training.ws.send('fixture:timeout');
  await wait(230);
  assert.equal(training.messages.filter(m=>m.type==='game').at(-1).game.status,'gameover');
  const afterTimeout=await (await api('play',viewer)).json();
  assert.equal(afterTimeout.stats.points,1000);
  assert.equal(afterTimeout.stats.games,0);
  assert.equal(afterTimeout.history.length,0);
  assert.equal((await queue(viewer,'casual')).waiting,true);
  console.log('PASS: custom deck ownership, validation, frozen roster, disconnect timeout, casual rating');
  console.log('PASS: mode separation, two seats, reconnect, result, ratings and private turns');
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
  const tools = client => client.messages.filter(m=>m.type==='table_tools').at(-1);
  const undo = (client,choice) => client.ws.send(JSON.stringify({type:'undo',id:tools(client).undo.id,choice}));
  undo(a,'request');
  await wait(120);
  assert(tools(b).undo.requested);
  undo(a,'approve');
  await wait(120);
  assert(tools(b).undo.requested);
  undo(b,'decline');
  await wait(120);
  assert.equal(tools(a).undo.requested,false);
  undo(a,'request');
  await wait(120);
  undo(b,'approve');
  await wait(150);
  assert(!tools(a).undo);
  const restored=await (await api('rooms/'+code+'/watch',viewer)).json();
  assert.equal(restored.players[0].hand,0);
  assert(!JSON.stringify(b.messages).includes('HostSecret'));
  a.ws.send(JSON.stringify({ type: 'game_start' }));
  await wait(300);
  const game = b.messages.find((m) => m.type === 'game')?.game;
  assert(game);
  assert(!JSON.stringify(game).includes('HostSecret'));
  assert(JSON.stringify(game).includes('GuestSecret'));
  const publicView = await (await api('rooms/' + code + '/watch', viewer)).json();
  assert(!JSON.stringify(publicView).includes('Secret'));
  assert.equal(publicView.players.length, 2);
  a.ws.send('fixture:equipment');
  await wait(120);
  const equipMessage=JSON.stringify({type:'game_equip',iid:'sword',targetIid:'wearer'});
  const current=seat=>seat.messages.filter(m=>m.type==='game').at(-1).game;
  b.ws.send(equipMessage);
  await wait(100);
  assert.equal(current(a).chain.length,0);
  a.ws.send(equipMessage);
  await wait(120);
  assert.equal(current(b).chain[0].equipIid,'sword');
  for(const seat of [a,b]){
    seat.ws.send(JSON.stringify({type:'game_pass'}));
    await wait(120);
  }
  for(const seat of [a,b]){
    const units=current(seat).battlefields[0].units;
    assert.equal(units.find(x=>x.iid==='wearer').equipmentMight,2);
    assert.equal(units.find(x=>x.iid==='sword').attached,'wearer');
  }
  console.log('PASS: Equipment ownership, priority, battlefield attachment on both clients');
  async function action(client,msg){
    client.ws.send(JSON.stringify(msg));
    await wait(140);
  }
  await action(a,{type:'game_play',iid:'veteran'});
  const transfer=current(a).decisions[0];
  assert.equal(transfer.action,'weapon');
  assert.deepEqual(current(b).decisions[0].options,[]);
  await action(a,{type:'game_decide',key:transfer.key,ids:['sword']});
  assert.equal(current(b).chain[0].trigger,'Weaponmaster');
  for(const seat of [a,b])await action(seat,{type:'game_pass'});
  const payment=current(a).decisions[0];
  assert.equal(payment.action,'weaponCost');
  await action(a,{type:'game_decide',key:payment.key,ids:['pay']});
  for(const seat of [a,b]){
    const after=current(seat);
    assert.equal(after.battlefields[0].units.find(x=>x.iid==='wearer').equipmentMight,0);
    const base=after.players[transfer.who].base;
    assert.equal(base.find(x=>x.iid==='sword').attached,'veteran');
    assert.equal(base.find(x=>x.iid==='veteran').equipmentMight,2);
  }
  console.log('PASS: two-seat Weaponmaster transfer and private payment');
  a.ws.send('fixture:choice');
  await wait(160);
  const latestChoice=client=>client.messages.filter(m=>m.type==='game').at(-1).game.decisions;
  assert.equal(latestChoice(a)[0].options[0].label,'PrivateChoice');
  assert.deepEqual(latestChoice(b)[0].options,[]);
  const selection=JSON.stringify({type:'game_decide',key:'test-prompt',ids:['skip']});
  b.ws.send(selection);
  await wait(120);
  assert(b.messages.some(m=>m.type==='error'&&m.message.includes('current decision')));
  a.ws.send(selection);
  await wait(150);
  assert.equal(latestChoice(a).length,0);
  assert.equal(latestChoice(b).length,0);
  assert(!JSON.stringify(b.messages).includes('PrivateChoice'));
  a.ws.send('fixture:finish');
  await wait(200);
  assert.equal(tools(a).deck[0].name,'HostSecret');
  assert.equal(tools(b).deck[0].name,'GuestSecret');
  assert.equal(tools(a).deck.length,1);
  assert.equal(tools(a).deck[0].index,1);
  a.ws.send(JSON.stringify({type:'rematch_ready',swaps:[{index:0,code:'rad-sp1-005'}]}));
  await wait(150);
  assert.equal(tools(a).ready.length,0);
  const swap = {type:'rematch_ready',swaps:[{index:tools(a).deck[0].index,code:'rad-sp1-005'}]};
  a.ws.send(JSON.stringify(swap));
  await wait(200);
  assert.equal(tools(a).deck[0].code,'rad-sp1-005');
  assert(!JSON.stringify(tools(b)).includes('rad-sp1-005'));
  a.ws.send(JSON.stringify({type:'game_start'}));
  await wait(120);
  assert(a.messages.some(m=>m.type==='error' && m.message.includes('confirm')));
  b.ws.close(1000);
  await wait(200);
  const back=await connect(code,guest,'Guest');
  await wait(150);
  assert.equal(tools(back).deck[0].name,'GuestSecret');
  assert.equal(tools(back).ready.length,1);
  back.ws.send(JSON.stringify({type:'rematch_ready',swaps:[]}));
  await wait(150);
  a.ws.send(JSON.stringify({type:'game_start'}));
  await wait(250);
  assert.equal(tools(a).ready.length,0);
  assert.equal(a.messages.filter(m=>m.type==='game').at(-1).game.status,'setup');
  assert(JSON.stringify(a.messages.filter(m=>m.type==='game').at(-1)).includes('rad-sp1-005'));
  a.ws.close(1000);
  await wait(400);
  assert.deepEqual(await rooms(), []);
  console.log('PASS: room privacy, chat, undo voting, spectator view, reconnect, sideboarding and rematch');
} finally {
  for (const ws of sockets) if (ws.readyState === 1) ws.close(1000);
  await mf.dispose();
}
