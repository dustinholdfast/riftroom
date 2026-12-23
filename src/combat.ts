// The worker, bot and table read the same public information for combat.
type Piece = {
  equipmentMight?: number;
  equipment?: string[];
  code: string;
  ownerId: string;
  tankT?: boolean;
  temporary?: boolean;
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
) =>
  | { type: string; might: number | null; kw?: { tank?: boolean; shield?: unknown; assault?: unknown } }
  | undefined;
export function isFighter(u: Piece, lookup: Catalog) {
  return (
    lookup(u.code)?.type === 'Unit' ||
    (u.code.startsWith('token-') && !['token-gold', 'token-bomb'].includes(u.code))
  );
}
export function copies(u: { equipment?: string[] }, code: string) {
  return u.equipment?.filter((x) => x === code).length || 0;
}
export function isTank(u: Piece, lookup: Catalog) {
  return lookup(u.code)?.kw?.tank || u.tankT || copies(u, 'rad-123-167') || copies(u, 'sfd-033-221');
}
export function might(u: Piece, defending: boolean, lookup: Catalog) {
  const d = lookup(u.code);
  let n = u.mightSetT ?? u.tokenMight ?? d?.might ?? 0;
  if (defending)
    n +=
      2 * (copies(u, 'sfd-064-221') + copies(u, 'rad-071-167')) +
      Number(d?.kw?.shield || 0) +
      (u.shieldT || 0);
  if (u.empowered && u.code === 'ven-007-166') n++;
  if (u.buff) n += 1 + (u.bonus || 0) + (u.code === 'ogn-065-298' ? 1 : 0);
  return Math.max(0, n + (u.equipmentMight || 0) + (u.buffT || 0));
}
export function combat<T extends Piece>(
  pieces: T[],
  attacker: string,
  lookup: Catalog,
  field = '',
  players: Record<string, { legendCode?: string | null }> = {},
) {
  const units = pieces.filter((u) => isFighter(u, lookup));
  const atk = units.filter((u) => u.ownerId === attacker),
    def = units.filter((u) => u.ownerId !== attacker);
  const aura = (id: string, code: string) =>
    pieces.filter((u) => u.ownerId === id && u.code === code).length;
  function strength(u: T, defending: boolean) {
    const duel = ['sfd-110-221', 'sfd-110a-221'].includes(u.code) && atk.length === 1 && def.length === 1;
    const side = defending ? def : atk;
    const alone = side.length === 1;
    const other = (code: string) => aura(u.ownerId, code) - Number(u.code === code);
    const tank = isTank(u, lookup);
    const bonus =
      Number(field === 'ogn-294-298') +
      Number(field === 'ven-159-166' && !!tank) +
      Number(field === 'unl-208-219' && defending && !!u.temporary) +
      (field === 'unl-210-219' && defending && alone ? -2 : 0) +
      Number(u.code === 'sfd-159-221' && !alone) +
      Number(u.code === 'ogn-055-298' && alone) * 2 +
      (['ogn-240-298', 'ogn-240a-298'].includes(u.code) ? side.filter((x) => x.buff).length : 0) +
      other('ogs-013-024') +
      (defending
        ? Number(alone && players[u.ownerId]?.legendCode === 'ogs-019-024') * 2
        : other('ogn-015-298'));
    return Math.max(
      0,
      (might(u, defending, lookup) + bonus) * (duel ? 2 : 1) +
        (defending
          ? 2 * aura(u.ownerId, 'rad-044-167')
          : aura(u.ownerId, 'rad-002-167') +
            (u.code === 'unl-154-219' && atk.length > 1 ? 2 : 0) +
            (u.code === 'ogn-015-298' ? 0 : Number(lookup(u.code)?.kw?.assault || 0)) +
            (u.assaultT || 0) +
            2 * copies(u, 'sfd-009-221')),
    );
  }
  const sum = (list: T[], defending: boolean) =>
    list.reduce((n, u) => n + (u.stunned ? 0 : strength(u, defending)), 0);
  return { atk, def, strength, atkMight: sum(atk, false), defMight: sum(def, true) };
}

export function canCross(
  u: { code: string; buff?: boolean; ganking?: boolean; equipment?: string[]; ownerId?: string },
  ability: string,
  field: string,
  here: { code: string; ownerId: string; attached?: string }[] = [],
) {
  return (
    u.ganking ||
    !!copies(u, 'rad-150-167') ||
    !!copies(u, 'sfd-133-221') ||
    here.some((g) => g.attached && g.code === 'sfd-192-221' && g.ownerId === u.ownerId) ||
    field === 'ogn-297-298' ||
    (u.code === 'ogn-125-298' && u.buff) ||
    /^(?:Ganking|\[Ganking\])|\n\[Ganking\]/.test(ability)
  );
}
