// The worker, bot and table read the same public information for combat.
type Piece = {
  code: string;
  ownerId: string;
  stunned: boolean;
  buff?: boolean;
  bonus?: number;
  empowered?: boolean;
  mightSetT?: number;
  tokenMight?: number;
  buffT: number;
  shieldT: number;
  assaultT: number;
};
type Catalog = (
  code: string,
) => { type: string; might: number | null; kw?: { shield?: unknown; assault?: unknown } } | undefined;
export function isFighter(u: Piece, lookup: Catalog) {
  return (
    lookup(u.code)?.type === 'Unit' ||
    (u.code.startsWith('token-') && !['token-gold', 'token-bomb'].includes(u.code))
  );
}
export function might(u: Piece, defending: boolean, lookup: Catalog) {
  const d = lookup(u.code);
  let n = u.mightSetT ?? u.tokenMight ?? d?.might ?? 0;
  if (defending) n += Number(d?.kw?.shield || 0) + (u.shieldT || 0);
  if (u.empowered && u.code === 'ven-007-166') n++;
  if (u.buff) n += 1 + (u.bonus || 0);
  return Math.max(0, n + (u.buffT || 0));
}
export function combat<T extends Piece>(pieces: T[], attacker: string, lookup: Catalog) {
  const units = pieces.filter((u) => isFighter(u, lookup));
  const atk = units.filter((u) => u.ownerId === attacker),
    def = units.filter((u) => u.ownerId !== attacker);
  const aura = (id: string, code: string) => pieces.filter((u) => u.ownerId === id && u.code === code).length;
  function strength(u: T, defending: boolean) {
    const duel = ['sfd-110-221', 'sfd-110a-221'].includes(u.code) && atk.length === 1 && def.length === 1;
    return (
      might(u, defending, lookup) * (duel ? 2 : 1) +
      (defending
        ? 2 * aura(u.ownerId, 'rad-044-167')
        : aura(u.ownerId, 'rad-002-167') +
          (u.code === 'unl-154-219' && atk.length > 1 ? 2 : 0) +
          Number(lookup(u.code)?.kw?.assault || 0) +
          (u.assaultT || 0))
    );
  }
  const sum = (list: T[], defending: boolean) =>
    list.reduce((n, u) => n + (u.stunned ? 0 : strength(u, defending)), 0);
  return { atk, def, strength, atkMight: sum(atk, false), defMight: sum(def, true) };
}
