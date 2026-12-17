import type { Deck } from './api';
import React, { useEffect, useState } from 'react';
type Match = { code: string; mode: string; created: number; winner: string | null; opponent: string };
type Profile = {
  history: Match[];
  stats: { games: number; wins: number; points: number };
  leaders: { name: string; points: number }[];
};
type Frame = {
  turn: number;
  active?: string;
  status: string;
  players: { name: string; score: number; base: string[] }[];
  fields: { name: string; units: string[] }[];
};
async function play<T>(method = 'GET', mode?: string, path = '', deckId = ''): Promise<T> {
  const res = await fetch('/api/play' + path, {
    method,
    body: mode ? JSON.stringify({ mode, deckId }) : undefined,
  });
  if (!res.ok)
    throw Error(
      ((await res.json().catch(() => ({}))) as { error?: string }).error ||
        'Unable to reach Quick Play. Please retry.',
    );
  return res.json();
}
function Replay({ code }: { code: string }) {
  const [frames, setFrames] = useState<Frame[]>([]);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    play<Frame[]>('GET', undefined, '/' + code)
      .then(setFrames)
      .catch((e) => setError(e.message));
  }, [code]);
  const frame = frames[index];
  if (!frame) return <p>{error || 'Loading turns…'}</p>;
  return (
    <section className="card">
      <div className="line">
        <button disabled={!index} onClick={() => setIndex(index - 1)}>
          Previous
        </button>
        <strong aria-live="polite">
          {frame.turn ? 'Turn ' + frame.turn + ' · ' + frame.active : 'Setup'} · {frame.status}
        </strong>
        <button disabled={index === frames.length - 1} onClick={() => setIndex(index + 1)}>
          Next
        </button>
      </div>
      {frame.players.map((p, i) => (
        <p key={i}>
          <b>
            {p.name} · {p.score}/8
          </b>{' '}
          — Base · {p.base.join(', ') || 'Empty'}
        </p>
      ))}
      {frame.fields.map((f, i) => (
        <p key={i}>
          {f.name} — {f.units.join(', ') || 'Empty'}
        </p>
      ))}
    </section>
  );
}
export function Quick({ uid, join, decks, onQueuedDeck, casualDeck }: { casualDeck?: string; onQueuedDeck: (id: string) => void; decks: Deck[]; uid: string; join: (code: string) => void }) {
  const [deckId, setDeckId] = useState(casualDeck || '');
  useEffect(() => {
    if (deckId && deckId !== 'reactions' && !decks.some(d => d.id === deckId)) setDeckId('');
  }, [deckId, decks]);
  const [profile, setProfile] = useState<Profile>();
  const [mode, setMode] = useState('');
  useEffect(() => { if (casualDeck) setMode('casual'); }, [casualDeck]);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [selected, select] = useState('');
  const [cancel, setCancel] = useState(false);
  useEffect(() => {
    play<Profile>()
      .then(setProfile)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!mode) return;
    onQueuedDeck(deckId);
    let stopped = false,
      timer: number;
    const start = Date.now();
    const clock = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    async function poll() {
      try {
        const result = await play<{ code?: string }>('POST', mode, '', deckId);
        if (stopped) return;
        if (result.code) {
          join(result.code);
          return;
        }
        timer = window.setTimeout(poll, 2500);
      } catch (e) {
        if (!stopped) {
          setError((e as Error).message);
          setMode('');
        }
      }
    }
    poll();
    return () => {
      stopped = true;
      onQueuedDeck('');
      clearInterval(clock);
      clearTimeout(timer);
      fetch('/api/play', { method: 'DELETE', keepalive: true }).catch(() => {});
    };
  }, [mode]);
  async function leave() {
    setCancel(true);
    setMode('');
    try {
      const result = await play<{ code?: string }>('DELETE');
      if (result.code) join(result.code);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCancel(false);
    }
  }
  const active = profile?.history.find((m) => !m.winner);
  const stats = profile?.stats;
  return (
    <section className="card" style={{ marginBottom: 24 }}>
      <div className="line">
        <h2>Quick Play</h2>
        <a href="#practice">Practice vs bot</a>
      </div>
      <p>
        Ranked games use Standard checks and move your rating by 16 points. Casual games leave it unchanged.
        Both queues allow 90 seconds to reconnect and 3 minutes per uninterrupted turn or response window.
        Canceled setup does not count as a match.
      </p>
      {!active && (
        <label className="fld">
          Match deck
          <select
            value={deckId}
            disabled={!!mode || cancel}
            onChange={(e) => {
              setDeckId(e.target.value);
              setError('');
            }}
          >
            <option value="">Shen · Units</option>
            <option value="reactions">Shen · Reactions</option>
            {decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          {deckId && deckId !== 'reactions' && (
            <small>
              Review Rules coverage in the deck builder. Manual effects will not resolve automatically.
            </small>
          )}
        </label>
      )}
      {active ? (
        <button className="primary" onClick={() => join(active.code)}>
          Resume {active.mode} match · {active.opponent}
        </button>
      ) : mode ? (
        <div className="row">
          <span role="status">
            Finding a {mode} opponent · {elapsed}s
          </span>
          <button onClick={leave}>Cancel search</button>
        </div>
      ) : (
        <div className="row">
          {['casual', 'ranked'].map((q) => (
            <button
              key={q}
              className={q === 'casual' ? 'primary' : ''}
              disabled={cancel}
              onClick={() => {
                setElapsed(0);
                setError('');
                setMode(q);
              }}
            >
              {q === 'casual' ? 'Play casual' : 'Play ranked'}
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {stats && (
        <details style={{ marginTop: 16 }}>
          <summary style={{ cursor: 'pointer' }}>
            My results · {stats.points} pts · {stats.wins} wins · {stats.games - stats.wins} losses ·{' '}
            {stats.games ? Math.round((100 * stats.wins) / stats.games) + '% wins' : 'No matches yet'}
          </summary>
          <h3>Ranked leaderboard</h3>
          {profile?.leaders.length ? (
            <ol>
              {profile.leaders.map((p, i) => (
                <li key={i}>
                  {p.name} · {p.points} pts
                </li>
              ))}
            </ol>
          ) : (
            <p>Finish a ranked match to appear here.</p>
          )}
          <h3>Recent matches</h3>
          {profile?.history
            .filter((m) => m.winner)
            .map((m) => (
              <div key={m.code}>
                <div className="line">
                  <span>
                    {new Date(m.created).toLocaleDateString()} · {m.mode} ·{' '}
                    {m.winner === uid ? 'Won' : 'Lost'} vs {m.opponent}
                  </span>
                  <button onClick={() => select(selected === m.code ? '' : m.code)}>
                    {selected === m.code ? 'Close' : 'Replay turns'}
                  </button>
                </div>
                {selected === m.code && <Replay code={m.code} />}
              </div>
            ))}
        </details>
      )}
    </section>
  );
}
