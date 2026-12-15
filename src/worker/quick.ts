import { json, roomCode } from './util';
import { currentUser, type Env } from './auth';

export async function quick(req: Request, env: Env, path: string) {
  const user = await currentUser(env, req);
  if (!user) return json({ error: 'Sign in to play.' }, 401);
  const id = user.id,
    now = Date.now();
  const sql = (s: string, ...args: (string | number)[]) => env.DB.prepare(s).bind(...args);
  const mine = '(a=? OR b=?)';
  const open = 'winner IS NULL AND ' + mine;
  const replay = path.match(/^\/api\/play\/([A-Z2-9]{6})$/);
  if (replay && req.method === 'GET') {
    const code = replay[1];
    if (
      !(await sql(
        'SELECT code FROM pairings WHERE code=? AND winner IS NOT NULL AND ' + mine,
        code,
        id,
        id,
      ).first())
    )
      return json({ error: 'Replay unavailable.' }, 404);
    return env.ROOM.get(env.ROOM.idFromName(code)).fetch('https://room/replay');
  }
  if (path !== '/api/play') return json({ error: 'Unknown route' }, 404);
  if (req.method === 'GET') {
    const [history, stats, leaders] = await env.DB.batch([
      sql(
        `SELECT code,mode,created,winner,display_name opponent FROM pairings JOIN users ON users.id=CASE WHEN a=? THEN b ELSE a END WHERE ${mine} ORDER BY created DESC LIMIT 20`,
        id,
        id,
        id,
      ),
      sql(
        `SELECT count(*) games,count(CASE WHEN winner=? THEN 1 END) wins,
      1000+coalesce(sum(CASE WHEN mode='ranked' THEN CASE WHEN winner=? THEN 16 ELSE -16 END ELSE 0 END),0) points
      FROM pairings WHERE winner IS NOT NULL AND ${mine}`,
        id,
        id,
        id,
        id,
      ),
      env.DB
        .prepare(`SELECT display_name name,1000+sum(CASE WHEN winner=id THEN 16 ELSE -16 END) points FROM pairings JOIN users ON id=a OR id=b
        WHERE mode='ranked' AND winner IS NOT NULL GROUP BY id ORDER BY points DESC, name LIMIT 10`),
    ]);
    return json({ history: history.results, stats: stats.results[0], leaders: leaders.results }, 200, {
      'cache-control': 'no-store',
    });
  }
  if (req.method === 'DELETE') {
    await sql('DELETE FROM waiting WHERE uid=?', id).run();
    return json((await sql('SELECT code FROM pairings WHERE ' + open, id, id).first()) || {});
  }
  if (req.method !== 'POST') return json({ error: 'Unsupported method' }, 405);
  const { mode } = await req.json<{ mode: string }>().catch(() => ({ mode: '' }));
  if (mode !== 'casual' && mode !== 'ranked') return json({ error: 'Choose a queue.' }, 400);
  const code = roomCode();
  // A single D1 transaction reserves the two seats, even with simultaneous polls.
  const results = await env.DB.batch([
    sql('DELETE FROM waiting WHERE expires<=?', now),
    sql(
      `INSERT INTO waiting SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM pairings WHERE ${open})
      ON CONFLICT(uid) DO UPDATE SET expires=excluded.expires,mode=excluded.mode`,
      id,
      mode,
      now,
      now + 12000,
      id,
      id,
    ),
    sql(
      `INSERT INTO pairings(code,mode,a,b,created) SELECT ?,?,uid,?,? FROM waiting
      WHERE mode=? AND uid<>? AND EXISTS(SELECT 1 FROM waiting WHERE uid=?) ORDER BY since LIMIT 1`,
      code,
      mode,
      id,
      now,
      mode,
      id,
      id,
    ),
    sql('INSERT INTO rooms_meta SELECT code,a,created FROM pairings WHERE code=?', code),
    sql(
      'DELETE FROM waiting WHERE uid IN (SELECT a FROM pairings WHERE code=? UNION SELECT b FROM pairings WHERE code=?)',
      code,
      code,
    ),
    sql('SELECT code FROM pairings WHERE ' + open, id, id),
  ]);
  return json(results.at(-1)!.results[0] || { waiting: true });
}
