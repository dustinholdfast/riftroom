import type { GameState } from './game';
export interface Deadline {
  who: string;
  reason: 'away' | 'move';
  until: number;
  turn: number;
}
export function deadline(
  g: GameState,
  online: (id: string) => boolean,
  old?: Deadline,
  now = Date.now(),
): Deadline | undefined {
  if (g.status === 'gameover') return;
  const players = Object.keys(g.players);
  if (players.length !== 2 || !players.some(online)) return;
  const absent = players.find((id) => !online(id));
  const wait = g.status === 'setup' ? players.filter((id) => !g.players[id].ready) : [];
  const actor =
    g.status === 'setup'
      ? wait.length === 1
        ? wait[0]
        : undefined
      : g.decisions?.[0]?.who || g.awaiting[0] || g.showdown?.focusId || g.activePlayer;
  const who = absent || actor;
  if (!who) return;
  const reason = absent ? 'away' : 'move';
  if (old && old.who === who && old.reason === reason && old.turn === g.turn) return old;
  return { who, reason, turn: g.turn, until: now + (absent ? 90000 : 180000) };
}
