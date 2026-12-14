import React, { useEffect, useState } from 'react';
import { api, type Deck, type DeckCard } from './api';
import './builder.css';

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
  const [filters, filter] = useState(empty);
  const [page, turn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const [retry, reload] = useState(0);
  const [preview, inspect] = useState<CatalogCard>();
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
  const matches = catalog.filter(
    (c) =>
      [c.fullName, c.code, c.ability].join(' ').toLowerCase().includes(query.trim().toLowerCase()) &&
      filters.every((v, i) => !v || values(c)[i].includes(v)),
  );
  const total = cards.reduce((n, c) => n + c.count, 0);
  const curve = Array<number>(8).fill(0);
  const domains = new Map<string, number>();
  const copies = new Map<string, number>();
  const groups = ['Main deck','Runes','Legend','Battlefields','Other'].map(title=>({title,items:[] as DeckCard[],count:0}));
  let main = 0;
  for (const card of cards) {
    const c = byCode.get(card.code);
    const group = groups[({'Unit':0,'Gear':0,'Spell':0,'Rune':1,'Legend':2,'Battlefield':3} as Record<string,number>)[c?.type || ''] ?? 4];
    group.items.push(card);
    group.count+=card.count;
    if (!c || !['Unit', 'Spell', 'Gear'].includes(c.type)) continue;
    main += card.count;
    copies.set(c.fullName, (copies.get(c.fullName) || 0) + card.count);
    if (c.energy != null) curve[Math.min(c.energy, 7)] += card.count;
    for (const d of c.domains) domains.set(d, (domains.get(d) || 0) + card.count);
  }
  const raw = cards.map((c) => c.count + ' ' + label(c) + ' (' + c.code + ')').join('\n');
  function change(code: string, delta: number) {
    if (busy) return;
    const c = byCode.get(code);
    if (cards.some((x) => x.code === code)) {
      setCards(
        cards.map((x) => (x.code === code ? { ...x, count: x.count + delta } : x)).filter((x) => x.count > 0),
      );
    } else if (c && delta > 0) {
      setCards([...cards, { code, name: c.name, fullName: c.fullName, imageUrl: c.imageUrl, count: 1 }]);
    }
  }
  async function save(copy = false) {
    setBusy(true);
    fail('');
    try {
      const title = copy ? name.trim().slice(0, 53) + ' (copy)' : name.trim();
      const result = await api.saveDeck(title, cards, raw, copy ? undefined : initial.id || undefined);
      saved(result.deck);
    } catch (e) {
      fail((e as Error).message);
      setBusy(false);
    }
  }
  const dirty = cards !== initial.cards || name !== initial.name;
  const invalid = busy || !name.trim() || !total || cards.length > 200 || cards.some((c) => c.count > 99);
  return (
    <main className="builder">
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
      </div>
      <div className="workspace">
        <section aria-label="Card library">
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
                filter(empty);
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
                <article key={c.code}>
                  <button
                    className="art"
                    aria-label={'Add ' + c.fullName}
                    disabled={busy}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/plain', c.code)}
                    onClick={() => change(c.code, 1)}
                  >
                    <img loading="lazy" src={c.imageUrl} alt={c.fullName} draggable={false} />
                    <b>{count ? count + ' ×' : '+'}</b>
                  </button>
                  <button className="inspect" onClick={() => inspect(c)} title="Inspect card">
                    {c.fullName}
                    <small>
                      {c.type} · {c.code}
                    </small>
                  </button>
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
          <h2 aria-live="polite">
            {total} cards · {main}/40 main
          </h2>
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
          <details>
            <summary>Basic checks</summary>
            <p>
              {main === 40
                ? '40 main cards'
                : main < 40
                  ? 'Add ' + (40 - main) + ' main cards'
                  : 'Remove ' + (main - 40) + ' main cards'}
              . Freeform rooms still use a single pile.
            </p>
            {groups[1].count<12 && <p>Game setup fills {12-groups[1].count} empty rune slots automatically.</p>}
            {groups[1].count>12 && <p>Only the first 12 runes will be used.</p>}
            {groups[2].count!==1 && <p>Include one legend to preselect it, or choose one during setup.</p>}
            <p>{groups[3].count?'One of your first three battlefields will be chosen at random.':'The game will supply a battlefield.'}</p>
            {groups[4].count>0 && <p>Tokens are excluded from the main deck in game mode.</p>}
            {[...copies]
              .filter(([, n]) => n > 3)
              .map(([d, n]) => (
                <p key={d}>
                  {d} · {n} copies. Check the copy limit.
                </p>
              ))}
            <small>These suggestions do not verify tournament legality.</small>
          </details>
          <div className="pile">
            {!total && <p>Choose a card from the library or drop one here.</p>}
            {groups.map((g,i)=><React.Fragment key={g.title}>
              {(i<4 || g.count>0) && <h3>{g.title} · {g.count}{[' / 40',' / 12',' / 1',' / 3',''][i]}</h3>}
            {g.items.map((c) => (
              <div key={c.code}>
                <button className="inspect" onClick={() => inspect(byCode.get(c.code))}>
                  {label(c)}
                  <small>{c.code}</small>
                </button>
                <button disabled={busy} aria-label={'Remove ' + label(c)} onClick={() => change(c.code, -1)}>
                  −
                </button>
                {c.count}
                <button disabled={busy} aria-label={'Increase ' + label(c)} onClick={() => change(c.code, 1)}>
                  +
                </button>
              </div>
            ))}
            </React.Fragment>)}
          </div>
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
      {preview && (
        <dialog
          ref={(d) => {
            if (d && !d.open) d.showModal();
          }}
          onClose={() => inspect(undefined)}
        >
          <button onClick={() => inspect(undefined)}>Close</button>
          <h2>{preview.fullName}</h2>
          <img src={preview.imageUrl} alt={preview.fullName} />
          <p>
            {preview.domains.join(' · ')} · {preview.type}
          </p>
          <p>{preview.ability}</p>
          <button
            className="primary"
            onClick={() => {
              change(preview.code, 1);
              inspect(undefined);
            }}
          >
            Add to deck
          </button>
        </dialog>
      )}
    </main>
  );
}
