import type { Env } from './auth';
import { json } from './util';

export async function importStarfoil(request: Request, env: Env) {
  const fail = (error: string, status: number) => json({ error }, status, { 'cache-control': 'no-store' });
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    return fail('Expected JSON.', 415);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await env.AUTH_LIMIT.limit({ key: 'starfoil:' + ip })).success)
    return fail('Try again in a minute.', 429);
  const body = await request.json<{ token?: string; share?: string }>().catch(() => null);
  const token = body?.token,
    share = body?.share;
  const claim =
    typeof token === 'string' && /^[\w-]{43}$/.test(token)
      ? { token }
      : typeof share === 'string' && /^[\w-]{22,128}$/.test(share)
        ? { share }
        : null;
  if (!claim) return fail('Check the Starfoil deck link.', 400);
  try {
    const result = await env.STARFOIL.fetch('https://starfoil/import', {
      method: 'POST',
      body: JSON.stringify(claim),
    });
    if (result.status === 404)
      return fail(
        'token' in claim
          ? 'This transfer expired or was already used. Return to Starfoil Deckbuilder and start a new transfer.'
          : 'No shared Riftbound deck found. Check that sharing is still on.',
        404,
      );
    if (result.ok) return json(await result.json(), 200, { 'cache-control': 'no-store' });
  } catch {}
  return fail('Starfoil is unavailable. Start a fresh transfer or use clipboard import.', 503);
}
