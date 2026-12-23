import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
import app from './src/worker/index';
export {RoomDO} from './src/worker/index';
export default {async fetch(req,env,ctx){
  let pin;
  const local={...env,AUTH_LIMIT:{limit:async()=>({success:true})},MAIL:{send:async msg=>{
    pin=msg.text.match(/[0-9]{6}/)[0];
  }}};
  if(new URL(req.url).pathname==='/api/auth/request-code'){
    const {email}=await req.clone().json();
    if(!email?.endsWith('@example.test'))return Response.json({error:'Use an @example.test address in this preview.'},{status:400});
    const r=await app.fetch(req,local,ctx);
    if(pin)return Response.json({sent:true,previewCode:pin},{headers:{'Cache-Control':'no-store'}});
    return r;
  }
  return app.fetch(req,local,ctx)
}};
`,
  },
  bundle: true,
  format: 'esm',
  write: false,
});
const mf = new Miniflare(
  convertV4MiniflareOptions({
    port: 3000,
    host: '127.0.0.1',
    workers: [
      {
        name: 'preview',
        modules: true,
        script: bundle.outputFiles[0].text,
        compatibilityDate: '2026-06-01',
        bindings: { COOKIE_SECRET: crypto.randomUUID() },
        d1Databases: ['DB'],
        durableObjects: { ROOM: { className: 'RoomDO', useSQLite: true } },
        serviceBindings: {
          ASSETS: async (req) => {
            const url = new URL(req.url);
            const path = url.pathname === '/' ? '/index.html' : url.pathname;
            if (!/^\/(assets\/[-\w.]+|cards.json|index.html|riftground\.webp|riftground-(icon|touch)\.png)$/.test(path))
              return new Response('', { status: 404 });
            const type = {
              png: 'image/png',
              webp: 'image/webp',
              html: 'text/html',
              css: 'text/css',
              js: 'text/javascript',
              json: 'application/json',
            }[path.split('.').pop()];
            try {
              return new Response(readFileSync('web/dist' + path), {
                headers: { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store' },
              });
            } catch {
              return new Response('', { status: 404 });
            }
          },
        },
      },
    ],
  }),
);
const db = await mf.getD1Database('DB');
for (const stmt of readFileSync('schema.sql', 'utf8').split(';'))
  if (stmt.trim()) await db.prepare(stmt).run();
console.log('Ready', await mf.ready);
