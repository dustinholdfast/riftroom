import {copies, exportDecklist} from './decklist';
import { support, labels, supportNote } from '../../src/support';
import { useInspection } from './Inspection';
import React, { useEffect, useState } from 'react';
import { api, type Deck, type DeckCard } from './api';
import './builder.css';
import { DeckRoles, CardRole, fits } from './DeckRoles';
import { checkDeck, role, eligible, cardSearch, markedChampion, legendChampion } from '../../src/validation';

export interface CatalogCard extends Omit<DeckCard, 'count'> {
  fullName: string;
  domains: string[];
  energy: number | null;
  type: string;
  set: string;
  ability?: string;
}
const pageSize = 16;
const label = (c: DeckCard) => c.fullName || c.name;
const keys = ['Domain', 'Type', 'Energy', 'Set'] as const;
const values = (c: CatalogCard) => [
  c.domains,
  [c.type],
  [c.energy == null ? 'None' : String(c.energy)],
  [c.set.toUpperCase()],
];
const empty = ['', '', '', ''];

export function Builder({
  initial,
  load,
  close,
  saved,
}: {
  initial: Deck;
  load: () => Promise<CatalogCard[]>;
  close: () => void;
  saved: (deck: Deck) => void;
}) {
  const [catalog, setCatalog] = useState<CatalogCard[]>([]);
  const [cards, setCards] = useState(initial.cards);
  const [name, setName] = useState(initial.name);
  const [query, search] = useState('');
  const [view, setView] = useState('');
  const [coverage, filterCoverage] = useState('');
  const [filters, filter] = useState(empty);
  const [page, turn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const [retry, reload] = useState(0);
  const lens = useInspection(catalog, false, undefined, (code) => change(code, 1));
  useEffect(() => {
    let live = true;
    load()
      .then((list) => {
        if (live) setCatalog(list);
      })
      .catch(() => {
        if (live) fail('Could not load the card library.');
      });
    return () => {
      live = false;
    };
  }, [retry, load]);
  const byCode = new Map(catalog.map((c) => [c.code, c]));
  const legends = cards.filter((x) => byCode.get(x.code)?.type === 'Legend');
  const legend = legends.length === 1 && legends[0].count === 1 ? byCode.get(legends[0].code) : undefined;
  const candidates = legend
    ? cards.flatMap((row) => {
        const c = byCode.get(row.code);
        return c && eligible(legend.name, c) ? [c] : [];
      })
    : [];
  const preference = markedChampion(cards, legend, (code) => byCode.get(code));
  const preferred = preference ? byCode.get(preference) : undefined;
  const currentView = !legend && ['Eligible', 'Fits'].includes(view) ? '' : view;
  const matches = catalog.filter(
    (c) =>
      cardSearch(c, query) &&
      (!currentView ||
        (currentView === 'Eligible'
          ? eligible(legend!.name, c)
          : currentView === 'Fits'
            ? fits(c, legend!)
            : role(c) === currentView)) &&
      (!coverage || support(c) === coverage) &&
      filters.every((v, i) => !v || values(c)[i].includes(v)),
  );
  if (legend && !currentView && !query.trim())
    matches.sort((a, b) => Number(eligible(legend.name, b)) - Number(eligible(legend.name, a)));
  function browse(value: string, focus = true) {
    setView(value);
    filter(empty);
    filterCoverage('');
    search('');
    turn(0);
    if (focus) document.getElementById('card-library')?.focus();
  }
  function pick(code: string) {
    if (busy || !legend) return;
    const c = byCode.get(code);
    if (code && (!c || !eligible(legend.name, c))) return;
    const next = cards.map(({ preferred, ...row }) => row);
    if (c && !next.some((x) => x.code === code)) next.push(asRow(c));
    setCards(next.map((row) => (row.code === code ? { ...row, preferred: true } : row)));
  }
  function asRow(c: CatalogCard): DeckCard {
    return { code: c.code, name: c.name, fullName: c.fullName, imageUrl: c.imageUrl, count: 1 };
  }
  const total = cards.reduce((n, c) => n + c.count, 0);
  const curve = Array<number>(8).fill(0);
  const domains = new Map<string, number>();
  const counts = labels.map((label) =>
    cards.reduce((n, row) => {
      const c = byCode.get(row.code);
      return n + ((c ? support(c) : 'Unsupported') === label ? row.count : 0);
    }, 0),
  );
  const issues = checkDeck(cards, byCode);
  const groups = ['Main deck', 'Runes', 'Legend', 'Battlefields', 'Other'].map((title) => ({
    title,
    items: [] as DeckCard[],
    count: 0,
  }));
  let main = 0;
  for (const card of cards) {
    const c = byCode.get(card.code);
    const group =
      groups[
        ({ Unit: 0, Gear: 0, Spell: 0, Rune: 1, Legend: 2, Battlefield: 3 } as Record<string, number>)[
          c?.type || ''
        ] ?? 4
      ];
    group.items.push(card);
    group.count += card.count;
    if (!c || !['Unit', 'Spell', 'Gear'].includes(c.type)) continue;
    main += card.count;
    if (c.energy != null) curve[Math.min(c.energy, 7)] += card.count;
    for (const d of c.domains) domains.set(d, (domains.get(d) || 0) + card.count);
  }
  const raw = exportDecklist(cards, preference, initial.sideboard);
  function change(code: string, delta: number) {
    if (busy) return;
    const c = byCode.get(code);
    if (c?.type === 'Legend' && delta > 0) {
      if (legend?.code === code) return;
      if (
        legends.length &&
        !confirm(
          'Replace the current Legend selection with ' + c.fullName + '? All main-deck cards will stay.',
        )
      )
        return;
      const next = cards.filter((row) => byCode.get(row.code)?.type !== 'Legend');
      setCards([
        ...next.map(({ preferred, ...row }) =>
          preferred && eligible(c.name, byCode.get(row.code)) ? { ...row, preferred: true } : row,
        ),
        asRow(c),
      ]);
      browse('', false);
      return;
    }
    const next = cards.some((row) => row.code === code)
      ? cards
          .map((row) => (row.code === code ? { ...row, count: row.count + delta } : row))
          .filter((row) => row.count > 0)
      : c && delta > 0
        ? [...cards, asRow(c)]
        : cards;
    if (c?.type === 'Legend') {
      setView('');
      setCards(next.map(({ preferred, ...row }) => row));
    } else setCards(next);
    turn(0);
  }
  async function save(copy = false) {
    setBusy(true);
    fail('');
    try {
      const title = copy ? name.trim().slice(0, 53) + ' (copy)' : name.trim();
      const result = await api.saveDeck(title, cards, raw, copy ? undefined : initial.id || undefined, initial.sideboard);
      saved(result.deck);
    } catch (e) {
      fail((e as Error).message);
      setBusy(false);
    }
  }
  const dirty = cards !== initial.cards || name !== initial.name;
  const invalid =
    busy ||
    !catalog.length ||
    !name.trim() ||
    !total ||
    cards.length > 200 ||
    cards.some((c) => c.count > 99);
  return (
    <main className="builder" {...lens.events}>
      {lens.panel}
      <div className="row">
        <button
          disabled={busy}
          onClick={() => {
            if (!dirty || confirm('Discard unsaved deck changes?')) close();
          }}
        >
          ← Lobby
        </button>
        <h1>Deck builder</h1>
        <a
          href="#deck-pane"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById('deck-pane')?.focus();
          }}
        >
          View deck ({total})
        </a>
        {!!catalog.length && (
          <div className="lineup-summary">
            <a
              href="#lineup"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById('lineup')?.focus();
              }}
            >
              {legend?.name || 'Choose Legend'} ·{' '}
              {preferred?.fullName || (candidates.length ? 'Choose at setup' : 'Choose Champion')}
            </a>
            <a
              href="#deck-pane"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById('deck-pane')?.focus();
              }}
            >
              {issues.length ? issues.length + ' checks' : '✓ Standard'}
            </a>
          </div>
        )}
      </div>
      {!!catalog.length && (
        <DeckRoles
          legend={legend}
          preferred={preferred}
          choices={candidates}
          legendCount={groups[2].count}
          counts={groups.map((g) => g.count)}
          browse={browse}
          pick={pick}
          busy={busy}
        />
      )}
      <div className="workspace">
        <section aria-label="Card library" id="card-library" tabIndex={-1}>
          <div className="role-filters" aria-label="Card roles" role="group">
            {['', 'Legend', 'Champion', 'Signature', ...(legend ? ['Eligible', 'Fits'] : [])].map((v) => (
              <button key={v} aria-pressed={currentView === v} onClick={() => browse(v)}>
                {v === 'Eligible' ? 'Eligible Champions' : v === 'Fits' ? 'Fits Legend' : v || 'All cards'}
              </button>
            ))}
          </div>
          {legend && (
            <small className="domain-key">
              Highlighted domains · {legend.domains.join(' + ')} · {legendChampion(legend.name)} can be your
              chosen Champion.
            </small>
          )}
          <input
            type="search"
            aria-label="Search cards"
            placeholder="Search by card name, code or ability"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              turn(0);
            }}
          />
          <label className="support-filter">
            Rules support
            <select
              value={coverage}
              onChange={(e) => {
                filterCoverage(e.target.value);
                turn(0);
              }}
            >
              <option value="">All cards</option>
              {labels.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <div className="facets">
            {keys.map((k, i) => (
              <select
                key={k}
                aria-label={k}
                value={filters[i]}
                onChange={(e) => {
                  filter(filters.map((v, j) => (i === j ? e.target.value : v)));
                  turn(0);
                }}
              >
                <option value="">{k}</option>
                {[...new Set(catalog.flatMap((c) => values(c)[i]))]
                  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
                  .map((v) => (
                    <option key={v}>{v}</option>
                  ))}
              </select>
            ))}
          </div>
          <div className="row">
            <b>{matches.length} cards</b>
            <button
              onClick={() => {
                setView('');
                filter(empty);
                filterCoverage('');
                search('');
                turn(0);
              }}
            >
              Clear filters
            </button>
            <span>Click or drag to add</span>
          </div>
          {!catalog.length &&
            (error ? (
              <button
                onClick={() => {
                  fail('');
                  reload(retry + 1);
                }}
              >
                Retry library
              </button>
            ) : (
              'Loading cards…'
            ))}
          {!!catalog.length && !matches.length && (
            <p>No cards match. Try a shorter search or clear the filters.</p>
          )}
          <div className="gallery">
            {matches.slice(page * pageSize, (page + 1) * pageSize).map((c) => {
              const count = cards.find((x) => x.code === c.code)?.count;
              return (
                <article key={c.code} data-eligible={!!legend && eligible(legend.name, c)}>
                  <CardRole card={c} legend={legend} preferred={preference === c.code} />
                  <button
                    className="art"
                    aria-label={
                      (legend?.code === c.code
                        ? 'Selected '
                        : c.type === 'Legend' && legends.length
                          ? 'Replace Legend with '
                          : 'Add ') + c.fullName
                    }
                    disabled={busy || legend?.code === c.code}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/plain', c.code)}
                    onClick={() => change(c.code, 1)}
                  >
                    <img
                      data-card={c.code}
                      loading="lazy"
                      src={c.imageUrl}
                      alt={c.fullName}
                      draggable={false}
                    />
                    <b>{legend?.code === c.code ? '✓' : count ? count + ' ×' : '+'}</b>
                  </button>
                  <button className="inspect" data-card={c.code} data-inspect title="Inspect card">
                    {c.fullName}
                    <small data-support={support(c)} title={supportNote(c)}>
                      {support(c)}
                    </small>
                    <small>
                      {c.type} · {c.code}
                      <span className="role-domains">
                        {c.domains.map((d) => (
                          <span data-match={legend?.domains.includes(d)} key={d}>
                            {d}
                          </span>
                        ))}
                      </span>
                    </small>
                  </button>
                  {legend && eligible(legend.name, c) && (
                    <button
                      className="choose-print"
                      disabled={busy}
                      aria-pressed={preference === c.code}
                      onClick={() => pick(preference === c.code ? '' : c.code)}
                    >
                      {preference === c.code
                        ? 'Clear preference'
                        : count
                          ? 'Set as preferred'
                          : 'Add & prefer'}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
          {!!matches.length && (
            <div className="row">
              <button disabled={!page} onClick={() => turn(page - 1)}>
                Previous
              </button>
              {page + 1} / {Math.ceil(matches.length / pageSize)}
              <button disabled={(page + 1) * pageSize >= matches.length} onClick={() => turn(page + 1)}>
                Next
              </button>
            </div>
          )}
        </section>
        <aside
          id="deck-pane"
          tabIndex={-1}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            change(e.dataTransfer.getData('text/plain'), 1);
          }}
        >
          <label>
            Deck name
            <input
              maxLength={60}
              disabled={busy}
              placeholder="Name your deck"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <a
            className="back-to-lineup"
            href="#lineup"
            onClick={(e) => {
              e.preventDefault();
              document.querySelector<HTMLElement>('.lineup')?.focus();
            }}
          >
            {legend?.name || 'Legend'} · {preferred?.fullName || 'Champion'} ↑
          </a>
          <h2 aria-live="polite">
            {total} cards · {main} main · 40 minimum
          </h2>
          {!!catalog.length && (
            <section className="deck-checks" aria-label="Standard checks">
              <b aria-live="polite">
                Standard checks · {issues.length ? issues.length + ' to review' : 'Passed'}
              </b>
              {!!issues.length && (
                <ul>
                  {issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              )}
              <small>
                Practice decks can still be saved.{' '}
                <a href="https://playriftbound.com/en-us/rules-hub/" target="_blank" rel="noreferrer">
                  Standard rules
                </a>
              </small>
            </section>
          )}
          <div className="curve">
            {curve.map((n, i) => (
              <div key={i}>
                {n}
                <i style={{ height: 2 + (36 * n) / Math.max(1, ...curve) }} />
                {i === 7 ? '7+' : i}
              </div>
            ))}
          </div>
          <small>Energy cost · Main deck only</small>
          <div className="row">
            {[...domains].map(([d, n]) => (
              <span className="badge" key={d}>
                {d} {n}
              </span>
            ))}
          </div>
          {total > 0 && (
            <details>
              <summary>Rules coverage · {Math.round((counts[0] * 100) / total)}% automated</summary>
              <progress value={counts[0]} max={total} />
              <p>{labels.map((l, i) => l + ' ' + counts[i]).join(' · ')} (all copies)</p>
              {cards.map((row) => {
                const c = byCode.get(row.code);
                return c && support(c) === 'Automated' ? null : (
                  <p key={row.code}>
                    {row.count} × {row.name} — {c ? supportNote(c) : 'Unknown card'}
                  </p>
                );
              })}
            </details>
          )}
          <div className="pile">
            {!total && <p>Choose a card from the library or drop one here.</p>}
            {groups.map((g, i) => (
              <React.Fragment key={g.title}>
                {(i < 4 || g.count > 0) && (
                  <h3>
                    {g.title} · {g.count}
                    {[' / 40+', ' / 12', ' / 1', ' / 3', ''][i]}
                  </h3>
                )}
                {g.items.map((c) => (
                  <div key={c.code}>
                    <button className="inspect" data-card={c.code} data-inspect>
                      {byCode.has(c.code) && (
                        <CardRole
                          card={byCode.get(c.code)!}
                          legend={legend}
                          preferred={preference === c.code}
                        />
                      )}
                      {label(c)}
                      <small>
                        {c.code} · {byCode.has(c.code) ? support(byCode.get(c.code)!) : 'Unsupported'}
                      </small>
                    </button>
                    <button
                      disabled={busy}
                      aria-label={'Remove ' + label(c)}
                      onClick={() => change(c.code, -1)}
                    >
                      −
                    </button>
                    {c.count}
                    <button
                      disabled={busy || byCode.get(c.code)?.type === 'Legend'}
                      aria-label={'Increase ' + label(c)}
                      onClick={() => change(c.code, 1)}
                    >
                      +
                    </button>
                  </div>
                ))}
              </React.Fragment>
            ))}
          </div>
          {!!initial.sideboard?.length && <details>
            <summary>Sideboard ({copies(initial.sideboard)})</summary>
            {initial.sideboard.map(c=><p key={c.code}>{c.count} × {label(c)}</p>)}
          </details>}
          {cards.length > 200 && <p>Reduce to 200 distinct cards to save.</p>}
          {cards.some((c) => c.count > 99) && <p>Reduce each printing to 99 copies or fewer.</p>}
          {error && <p role="alert">{error}</p>}
          <div className="row">
            <button className="primary" disabled={invalid} onClick={() => save()}>
              {initial.id ? 'Save changes' : 'Save and select'}
            </button>
            {initial.id && (
              <button disabled={invalid} onClick={() => save(true)}>
                Save a copy
              </button>
            )}
            <button
              disabled={!total}
              onClick={() => {
                const url = URL.createObjectURL(new Blob([raw], { type: 'text/plain' }));
                const a = document.createElement('a');
                a.href = url;
                a.download = (name || 'Deck') + '.txt';
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              Export
            </button>
          </div>
        </aside>
      </div>
    </main>
  );
}
