// Only codes sent through the mail binding can establish a verified session.
import { json, sha256hex, hmacSign, randomToken, sixDigitCode, getCookie, sessionCookie } from './util';

export interface Env {
  STARFOIL: Fetcher;
  DB: D1Database;
  ROOM: DurableObjectNamespace;
  ASSETS: Fetcher;
  COOKIE_SECRET: string;
  MAIL: SendEmail;
  AUTH_LIMIT: RateLimit;
}

const SESSION_TTL_S = 30 * 24 * 3600;
const CODE_TTL_MS = 10 * 60 * 1000;
const CODE_RESEND_MS = 45 * 1000;
const normalizeEmail = (e: unknown): string | null => {
  if (typeof e !== 'string') return null;
  const email = e.trim().toLowerCase();
  return /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) && email.length <= 254 ? email : null;
};

export async function requestCode(env: Env, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { email?: string };
  const email = normalizeEmail(body.email);
  if (!email) return json({ error: 'Enter a valid email address.' }, 400);

  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await env.AUTH_LIMIT.limit({key:ip})).success)
    return json({error:'Too many requests. Try again in a minute.'},429);
  const now = Date.now();
  const code = sixDigitCode();
  const codeHash = await hmacSign('email-v2:'+email+':'+code,env.COOKIE_SECRET);
  const result = await env.DB.prepare(
    `INSERT INTO auth_codes (email, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0)
     ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0
     WHERE auth_codes.expires_at <= ?`,
  ).bind(email, codeHash, now + CODE_TTL_MS, now + CODE_TTL_MS - CODE_RESEND_MS).run();
  if (!result.meta.changes) return json({ok:true,sent:false});
  try {
    await env.MAIL.send({
      from:'no-reply@riftroom.dustinperkins.net', to:email, subject:'Your Riftground sign-in code',
      text:'Your Riftground sign-in code is '+code+'. It expires in 10 minutes. Never share this code. If you did not request it, ignore this message.'
    });
  } catch {
    await env.DB.prepare('DELETE FROM auth_codes WHERE email = ? AND code_hash = ?').bind(email,codeHash).run();
    return json({error:'Email delivery failed. Please try again later.'},503);
  }
  return json({ok:true,sent:true});
}

export async function verifyCode(env: Env, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { email?: string; code?: string; name?: string };
  const email = normalizeEmail(body.email);
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!email || !/^\d{6}$/.test(code)) return json({ error: 'Enter the 6-digit code.' }, 400);

  const row = await env.DB.prepare('SELECT code_hash, expires_at, attempts FROM auth_codes WHERE email = ?').bind(email).first<{ code_hash: string; expires_at: number; attempts: number }>();
  if (!row) return json({ error: 'Request a new code.' }, 400);
  if (Date.now() > row.expires_at) return json({ error: 'That code expired. Request a new one.' }, 400);
  if (row.attempts >= 5) return json({ error: 'Too many attempts. Request a new code.' }, 400);

  const codeHash = await hmacSign('email-v2:'+email+':'+code,env.COOKIE_SECRET);
  if (codeHash !== row.code_hash) {
    await env.DB.prepare('UPDATE auth_codes SET attempts = attempts + 1 WHERE email = ? AND code_hash = ?').bind(email,row.code_hash).run();
    return json({ error: 'That code is not correct.' }, 400);
  }
  const consumed = await env.DB.prepare('DELETE FROM auth_codes WHERE email = ? AND code_hash = ? AND expires_at > ? AND attempts < 5')
    .bind(email,codeHash,Date.now()).run();
  if (!consumed.meta.changes) return json({error:'Request a new code.'},400);

  let user = await env.DB.prepare('SELECT id, email, display_name FROM users WHERE email = ?').bind(email).first<{ id: string; email: string; display_name: string | null }>();
  if (!user) {
    const id = crypto.randomUUID();
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 32) : email.split('@')[0].slice(0, 32);
    await env.DB.prepare('INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)').bind(id, email, name, Date.now()).run();
    user = { id, email, display_name: name };
  }

  const token = randomToken(32);
  const sig = await hmacSign('verified-v2:'+token, env.COOKIE_SECRET);
  const signed = `${token}.${sig}`;
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256hex(token), user.id, Date.now() + SESSION_TTL_S * 1000).run();

  return json({ ok: true, user: { id: user.id, email: user.email, name: user.display_name } }, 200, {
    'set-cookie': sessionCookie(signed, SESSION_TTL_S),
  });
}

export async function currentUser(env: Env, req: Request): Promise<{ id: string; email: string; display_name: string | null } | null> {
  const signed = getCookie(req, 'rr_session');
  if (!signed) return null;
  const [token, sig] = signed.split('.');
  if (!token || !sig || (await hmacSign('verified-v2:'+token, env.COOKIE_SECRET)) !== sig) return null;
  const tokenHash = await sha256hex(token);
  const s = await env.DB.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').bind(tokenHash).first<{ user_id: string; expires_at: number }>();
  if (!s || Date.now() > s.expires_at) return null;
  return env.DB.prepare('SELECT id, email, display_name FROM users WHERE id = ?').bind(s.user_id)
    .first<{ id: string; email: string; display_name: string | null }>();
}

export async function me(env: Env, req: Request): Promise<Response> {
  const u = await currentUser(env, req);
  if (!u) return json({ user: null }, 200);
  return json({ user: { id: u.id, email: u.email, name: u.display_name } });
}

export async function logout(env: Env, req: Request): Promise<Response> {
  const signed = getCookie(req, 'rr_session');
  if (signed) {
    const [token] = signed.split('.');
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256hex(token)).run();
  }
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
}

export async function updateName(env: Env, req: Request): Promise<Response> {
  const u = await currentUser(env, req);
  if (!u) return json({ error: 'Not signed in.' }, 401);
  const body = (await req.json().catch(() => ({}))) as { name?: string };
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 32) : '';
  if (!name) return json({ error: 'Enter a display name.' }, 400);
  await env.DB.prepare('UPDATE users SET display_name = ? WHERE id = ?').bind(name, u.id).run();
  return json({ ok: true, user: { id: u.id, email: u.email, name } });
}
