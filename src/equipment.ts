// The catalog contains both "Equip" and "[Equip]". Only read the cost line,
// never numbers or Power symbols in the granted ability or reminder text.
type Definition = { type: string; name: string; ability?: string; domains: string[] };
export function equipPrice(def: Definition | undefined, might = 0, exhaust = false) {
  if (def?.type !== 'Gear') return;
  const line = def.ability?.match(/^\[?Equip\]?\s+([^\n(]+)/m)?.[1];
  if (!line) return;
  const alternative = line.includes('or exhaust a friendly unit');
  const extra =
    alternative && exhaust
      ? 'exhaust'
      : line.includes('Kill a friendly unit')
        ? 'kill'
        : line.includes('Recycle 2')
          ? 'recycle'
          : line.includes('Spend 1 XP')
            ? 'xp'
            : undefined;
  const energy = Math.max(
    0,
    Number(line.match(/\[(\d+)\]/)?.[1] || 0) - (line.includes('reduced by the Might') ? might : 0),
  );
  const domains = line.includes('[A]') ? [] : def.domains;
  const power = extra !== 'exhaust' && /\[[CA]\]/.test(line) ? 1 : 0;
  const label = [
    energy && energy + ' Energy',
    power && '1 ' + (domains.join('/') || 'any-domain') + ' Power',
    extra === 'xp' && '1 XP',
    extra === 'recycle' && 'Recycle 2 from trash',
    extra === 'exhaust' && 'Exhaust a friendly unit',
    extra === 'kill' && 'Kill a friendly unit',
  ]
    .filter(Boolean)
    .join(' + ');
  if (!label) return;
  return { energy, power, domains, extra, alternative, label };
}
