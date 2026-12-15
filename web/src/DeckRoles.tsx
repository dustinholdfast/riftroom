import React from 'react';
import { banned, eligible, inDomains, legendChampion, role, signatureOwner } from '../../src/validation';
import type { CatalogCard } from './Builder';

export function fits(c: CatalogCard, legend: CatalogCard) {
  const owner = signatureOwner(c);
  return (
    c.type !== 'Legend' &&
    c.type !== 'Token' &&
    inDomains(legend, c) &&
    !banned(c) &&
    (!owner || owner === legendChampion(legend.name))
  );
}

function Mark({ kind }: { kind: string }) {
  return (
    <span className="role-mark" data-kind={kind}>
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        width="15"
        height="15"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      >
        <path
          d={
            kind === 'Legend'
              ? 'M3 6l5 5 4-8 4 8 5-5-2 11H5zM5 21h14'
              : kind === 'Champion'
                ? 'M12 2L3 6v5q0 6 9 11 9-5 9-11V6zM8 11l3 3 5-6'
                : 'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z'
          }
        />
      </svg>
      {kind}
    </span>
  );
}
export function CardRole({
  card,
  legend,
  preferred,
}: {
  card: CatalogCard;
  legend?: CatalogCard;
  preferred?: boolean;
}) {
  const kind = role(card);
  const owner = signatureOwner(card);
  const issue = banned(card)
    ? 'Banned in Standard'
    : !legend || card.type === 'Legend'
      ? ''
      : owner && owner !== legendChampion(legend.name)
        ? 'Requires ' + owner
        : !inDomains(legend, card)
          ? 'Outside domains'
          : '';
  return (
    <span className="role-labels">
      {kind && <Mark kind={kind} />}
      {kind === 'Legend' && <span>{legendChampion(card.name)}</span>}
      {owner && !issue && <span>{owner}</span>}
      {issue ? (
        <span className="role-warning">{issue}</span>
      ) : preferred ? (
        <strong>✓ Preferred</strong>
      ) : legend && eligible(legend.name, card) ? (
        <strong>✓ Eligible</strong>
      ) : null}
    </span>
  );
}

type Props = {
  legend?: CatalogCard;
  preferred?: CatalogCard;
  choices: CatalogCard[];
  legendCount: number;
  counts: number[];
  browse: (filter: string) => void;
  pick: (code: string) => void;
  busy: boolean;
};
export function DeckRoles({ legend, preferred, choices, legendCount, counts, browse, pick, busy }: Props) {
  const champion = legend && legendChampion(legend.name);
  return (
    <section id="lineup" tabIndex={-1} aria-label="Deck lineup" className="lineup">
      <div className="role-slots">
        <div className="role-slot">
          {legend?.imageUrl && <img src={legend.imageUrl} alt="" data-card={legend.code} />}
          <div>
            <Mark kind="Legend" />
            <b>{legend?.fullName || (legendCount ? 'Multiple Legends' : 'Choose a Legend')}</b>
            <small>
              {legend
                ? [champion, ...legend.domains].join(' · ')
                : legendCount
                  ? 'Select one for Standard play.'
                  : 'Sets the domains and Champion for your deck.'}
            </small>
          </div>
          <button disabled={busy} onClick={() => browse('Legend')}>
            {legend ? 'Change' : 'Browse Legends'}
          </button>
        </div>
        <div className="role-slot">
          {preferred?.imageUrl && <img src={preferred.imageUrl} alt="" data-card={preferred.code} />}
          <div>
            <Mark kind="Champion" />
            {choices.length ? (
              <select
                aria-label="Preferred Champion"
                disabled={busy}
                value={preferred?.code || ''}
                onChange={(e) => pick(e.target.value)}
              >
                <option value="">Choose during setup</option>
                {choices.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.fullName} · {c.code}
                    {banned(c) ? ' · Banned' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <b>{champion ? 'Add a ' + champion + ' unit' : 'No preference yet'}</b>
            )}
            <small>
              {preferred
                ? 'Included in main deck · Confirm at setup'
                : legend
                  ? choices.length
                    ? 'Choose a preferred printing or decide at setup.'
                    : 'Counts toward the 40-card minimum.'
                  : 'Choose one Legend to find eligible units.'}
            </small>
          </div>
          <button disabled={busy || !legend} onClick={() => browse('Eligible')}>
            Find {champion || 'Champions'}
          </button>
        </div>
      </div>
      <div className="role-counts" aria-live="polite">
        {['Main deck', 'Runes', 'Legend', 'Battlefields'].map((title, i) => (
          <span key={title} data-valid={i === 0 ? counts[i] >= 40 : counts[i] === [40, 12, 1, 3][i]}>
            {title}{' '}
            <b>
              {counts[i]} / {['40+', '12', '1', '3'][i]}
            </b>
          </span>
        ))}
        <span data-valid={!!choices.length}>
          Champion <b>{preferred ? 'Preferred' : choices.length ? 'Eligible' : 'Missing'}</b>
        </span>
      </div>
    </section>
  );
}
