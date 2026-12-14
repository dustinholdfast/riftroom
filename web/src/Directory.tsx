import React, { useEffect, useState } from 'react';
import { api } from './api';

type Listing = Awaited<ReturnType<typeof api.rooms>>['rooms'];
type View = Awaited<ReturnType<typeof api.watch>>;
export type Rival = { id: string; name: string; code: string; favorite?: boolean };
export function rivals(userId: string): Rival[] {
  try {
    const items = JSON.parse(localStorage.getItem('opponents_' + userId) || '[]');
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}
export function remember(userId: string, items: Rival[]) {
  try {
    localStorage.setItem('opponents_' + userId, JSON.stringify(items));
  } catch {}
}

export function Directory({
  locked,
  join,
  userId,
}: {
  locked: boolean;
  join: (code: string) => void;
  userId: string;
}) {
  const [list, setList] = useState<Listing>();
  const [code, watch] = useState('');
  const [view, show] = useState<View>();
  const [error, fail] = useState('');
  const [tick, refresh] = useState(0);
  const [people, update] = useState(() => rivals(userId));
  useEffect(() => {
    let live = true;
    let timer: number;
    async function fetchTable() {
      try {
        if (code) {
          const data = await api.watch(code);
          if (live) show(data);
        } else {
          const { rooms } = await api.rooms();
          if (live) setList(rooms);
        }
        if (live) fail('');
      } catch {
        if (live) fail(code ? 'This table is unavailable.' : 'Could not load the room list.');
      } finally {
        if (live) timer = window.setTimeout(fetchTable, code ? 5000 : 20000);
      }
    }
    fetchTable();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [code, tick]);
  function switchView(next: string) {
    watch(next);
    show(undefined);
    fail('');
  }
  return (
    <section className="directory">
      <div className="line">
        <h2>{code ? 'Watching ' + code : 'Public tables'}</h2>
        <button onClick={() => (code ? switchView('') : refresh(tick + 1))}>
          {code ? 'Back to tables' : 'Refresh'}
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : code ? (
        view ? (
          <div aria-live="polite">
            <small>
              Read only · Updates every 5 seconds · {view.status} {view.turn && '· Turn ' + view.turn}
            </small>
            {view.players.map((p, i) => (
              <div className="table-entry" key={i}>
                <strong>
                  {p.name} {p.online ? '' : '(away)'}
                </strong>{' '}
                · {p.hand} in hand {p.score != null && '· ' + p.score + ' pts'}
                <small>{p.board.join(' · ') || 'No cards on board'}</small>
              </div>
            ))}
            {view.fields.map((f, i) => (
              <p key={i}>
                <b>{f.name}</b> — {f.units.join(', ') || 'Empty'}
              </p>
            ))}
          </div>
        ) : (
          <p>Opening table…</p>
        )
      ) : !list ? (
        <p>Finding tables…</p>
      ) : !list.length ? (
        <p>No public tables yet. Choose Public when creating a room to host the first one.</p>
      ) : (
        list.map((r) => (
          <div key={r.code} className="line table-entry">
            <div>
              <strong>{r.host}</strong>
              <small>
                {r.code} · {r.seats < 2 ? '1 seat open' : 'Full'}
              </small>
            </div>
            <div className="row">
              <button onClick={() => switchView(r.code)}>Watch</button>
              {r.seats < 2 && (
                <button className="primary" disabled={locked} onClick={() => join(r.code)}>
                  Join
                </button>
              )}
            </div>
          </div>
        ))
      )}
      {!!people.length && !code && (
        <details>
          <summary>Recent opponents · {people.length}</summary>
          <small>Star a player to keep them on this device. Rejoin opens your previous room.</small>
          {[...people]
            .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite))
            .map((p) => (
              <div className="line table-entry" key={p.id}>
                <button
                  aria-pressed={!!p.favorite}
                  onClick={() => {
                    const next = people.map((x) => (x.id === p.id ? { ...x, favorite: !x.favorite } : x));
                    update(next);
                    remember(userId, next);
                  }}
                >
                  {p.favorite ? '★' : '☆'} {p.name}
                </button>
                <button disabled={locked} onClick={() => join(p.code)}>
                  Rejoin {p.code}
                </button>
              </div>
            ))}
        </details>
      )}
    </section>
  );
}
