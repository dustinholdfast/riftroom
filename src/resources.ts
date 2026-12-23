// Pure payment planning shared by the hand hints and authoritative game engine.
type Price = {
  extraPower?: number;
  code: string;
  energy: number | null;
  power: number | null;
  domains: string[];
  type: string;
};
type Source = { code: string; exhausted: boolean; ownerId: string };
type Rune = { domain: string; exhausted: boolean };
type Wallet<R> = {
  userId: string;
  runesBoard: R[];
  legendCode: string | null;
  legendExhausted: boolean;
  played?: number;
  trash: unknown[];
};
export function energyCost(def: Price, p: Pick<Wallet<Rune>, 'trash' | 'played'>) {
  const discount =
    def.code === 'ogn-195-298' ? p.trash.length : def.code === 'ogn-012-298' && p.played ? 2 : 0;
  const energy = Math.max(0, (def.energy || 0) - discount);
  return energy;
}
export const powerGear = new Set(
  'sfd-222-221 sfd-226-221 sfd-229-221 sfd-231-221 sfd-234-221 sfd-238-221 ogn-040-298 ogn-081-298 ogn-120-298 ogn-163-298 ogn-204-298 ogn-245-298'.split(
    ' ',
  ),
);

export function planPayment<U extends Source, R extends Rune>(
  p: Wallet<R>,
  def: Price,
  board: U[],
  showdown: boolean,
  cardDef: (code: string) => { domains: string[] } | undefined,
  reserved?: U | null,
) {
  const energyNeeded = def.energy ?? 0;
  const powerNeeded = def.power ?? 0;
  const specific = def.domains.filter((d) => d !== 'Colorless');
  // Unspecified or colorless Power defaults to any basic rune in casual play.
  const payDomains = specific.length ? specific : ['Body', 'Calm', 'Chaos', 'Fury', 'Mind', 'Order'];
  // Reserve the complete payment before changing any board state. Prefer renewable
  // gear over recycling a rune. A rune may supply both Energy and Power.
  const sources = board.filter((x) => x !== reserved && x.ownerId === p.userId && !x.exhausted);
  const taps: U[] = [];
  const ready = p.runesBoard.filter((r) => !r.exhausted);
  let deficit = Math.max(0, energyNeeded - ready.length);
  let tapLegend = false;
  for (const u of sources) {
    if (!deficit) break;
    const energy = ['ogn-098-298', 'unl-093-219'].includes(u.code)
      ? 1
      : u.code === 'ogs-014-024' && def.type === 'Spell'
        ? 2
        : 0;
    if (energy) {
      taps.push(u);
      deficit = Math.max(0, deficit - energy);
    }
  }
  if (
    deficit &&
    !p.legendExhausted &&
    p.legendCode &&
    ((p.played && ['ogn-253-298', 'ogn-302-298', 'ogn-302-star-298'].includes(p.legendCode)) ||
      (showdown && ['unl-197-219', 'unl-234-219', 'unl-234-star-219'].includes(p.legendCode)))
  ) {
    tapLegend = true;
    deficit--;
  }
  if (deficit) return { error: 'Need ' + deficit + ' energy' };
  const recycle: R[] = [];
  const gold: U[] = [];
  for (let i = 0; i < powerNeeded + (def.extraPower || 0); i++) {
    const anyDomain = i >= powerNeeded;
    const gear = sources.find(
      (x) =>
        powerGear.has(x.code) &&
        !taps.includes(x) &&
        (anyDomain || cardDef(x.code)?.domains.some((d) => payDomains.includes(d))),
    );
    if (gear) {
      taps.push(gear);
      continue;
    }
    const coin = sources.find(
      (x) => ['token-gold', 'unl-t05', 'sfd-t03'].includes(x.code) && !gold.includes(x),
    );
    if (coin) {
      gold.push(coin);
      continue;
    }
    const r = p.runesBoard.find(
      (x) => (anyDomain || payDomains.includes(x.domain)) && !recycle.includes(x),
    );
    if (!r)
      return {
        error: 'Need power',
        detail: anyDomain
          ? 'Need extra Power for Deflect.'
          : 'Need ' +
            powerNeeded +
            ' ' +
            payDomains.join('/') +
            ' Power — insufficient matching resources.',
      };
    recycle.push(r);
  }
  return { ready: ready.slice(0, energyNeeded), taps, tapLegend, gold, recycle };
}
