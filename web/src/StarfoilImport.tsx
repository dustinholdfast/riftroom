import React, { useState, useRef, useEffect } from 'react';
import { api, type User, type Deck } from './api';
import { review, type Transfer } from './starfoil';
import { cardDef } from '../../src/worker/game';
import { support } from '../../src/support';
import Practice from './Practice';
import { Quick } from './Quick';

export default function StarfoilImport({
  claim,
  user,
  loading,
  signIn,
  join,
}: {
  claim: string;
  user: User | null;
  loading: boolean;
  signIn: React.ReactNode;
  join: (code: string) => void;
}) {
  const [link, setLink] = useState('');
  const [deck, setDeck] = useState<ReturnType<typeof review>>();
  const [busy, setBusy] = useState(!!claim);
  const [error, setError] = useState('');
  const [practice, setPractice] = useState(false);
  const [saved, setSaved] = useState<Deck>();
  const [play, setPlay] = useState(false);
  const started = useRef(false);
  async function load(body: { share: string } | { token: string }) {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/starfoil', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as Transfer & { error?: string };
      if (!res.ok) throw Error(data.error);
      setDeck(review(data));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    // React StrictMode replays effects. A private token must be redeemed only once.
    if (!claim || started.current) return;
    started.current = true;
    history.replaceState(null, '', '#starfoil');
    const [kind, value] = claim.split('/');
    void load(kind === 'private' ? { token: value } : { share: value });
  }, [claim]);
  async function save(queue: boolean) {
    if (!deck || busy) return;
    setBusy(true);
    setError('');
    try {
      const { deck: copy } = await api.saveDeck(deck.name, deck.cards, '');
      try {
        localStorage.setItem('riftroom_selected_deck', copy.id);
      } catch {}
      setSaved(copy);
      setPlay(queue);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (practice && deck) return <Practice imported={deck.cards} back={() => setPractice(false)} />;
  const blocked = !!deck?.errors.length;
  return (
    <main className="wrap" style={{ maxWidth: 760, paddingTop: 32 }}>
      <div className="row">
        <h2>Import from Starfoil</h2>
        <a href={user ? '#lobby' : '#/'}>{user ? 'Lobby' : 'Home'}</a>
      </div>
      {error && <p role="alert">{error}</p>}
      {!deck ? (
        busy ? (
          <p role="status">Checking cards…</p>
        ) : (
          <form
            className="card"
            onSubmit={(e) => {
              e.preventDefault();
              const id = link
                .trim()
                .match(/^https:\/\/decks\.starfoil\.store\/d\/([\w-]{22,128})\/?(?:[?#].*)?$/i)?.[1];
              if (id) void load({ share: id });
              else setError('Paste a Starfoil share link starting with https://decks.starfoil.store/d/');
            }}
          >
            <label>
              Shared Riftbound deck
              <input
                style={{ width: '100%', margin: '12px 0' }}
                required
                type="url"
                placeholder="https://decks.starfoil.store/d/…"
                value={link}
                onChange={(e) => setLink(e.target.value)}
              />
            </label>
            <button className="primary">Review deck</button>
            <p>
              For a private deck, open it in{' '}
              <a href={import.meta.env.MODE === 'sandbox' ? '/builder/' : 'https://decks.starfoil.store/'}>
                Starfoil Deckbuilder
              </a>{' '}
              and use the play button to send it to Riftground. The link works once for five minutes.
            </p>
          </form>
        )
      ) : (
        <>
          <section className="card">
            <h2>{deck.name}</h2>
            <p>
              Legend · <strong>{deck.legend?.fullName || 'Missing'}</strong>
            </p>
            <p>
              Chosen Champion · <strong>{deck.champion?.fullName || 'Missing'}</strong>
            </p>
            <p>
              {deck.main} main (including Champion){' '}
              {['Rune', 'Battlefield'].map((type) => (
                <span key={type}>
                  {' '}
                  · {deck.cards.reduce(
                    (n, r) => n + (cardDef(r.code)?.type === type ? r.count : 0),
                    0,
                  )}{' '}
                  {type.toLowerCase()}s
                </span>
              ))}
            </p>
            <div className="row">
              {Object.entries(deck.coverage).map(([level, count]) => (
                <span className="badge" key={level}>
                  {count} {level}
                </span>
              ))}
            </div>
            <p>
              Casual · {blocked || deck.casual ? 'Needs changes' : 'Ready'} &nbsp; Ranked ·{' '}
              {blocked || deck.issues.length ? 'Needs changes' : 'Eligible'}
            </p>
            {deck.errors.map((e, i) => (
              <p role="alert" key={i}>
                {e}
              </p>
            ))}
            {deck.casual && <p>{deck.casual}</p>}
            {deck.notes.map((note, i) => (
              <p key={i}>{note}</p>
            ))}
            {!!deck.issues.length && (
              <details>
                <summary>Ranked checks ({deck.issues.length})</summary>
                {deck.issues.map((issue) => (
                  <p key={issue}>{issue}</p>
                ))}
              </details>
            )}
            <details>
              <summary>Card list and automation</summary>
              {deck.cards.map((c) => (
                <p key={c.code}>
                  {c.count} × {c.fullName} · {c.code} · {support(cardDef(c.code)!)}
                </p>
              ))}
            </details>
            {deck.name.length > 60 && <p>Riftground saves the first 60 characters of the deck name.</p>}
            <p>Saving creates an independent Riftground copy. Changes here won’t affect Starfoil.</p>
            {saved && <p role="status">Saved to Your Decks.</p>}
            {!blocked && !play && (
              <div className="row">
                {!deck.casual && (
                  <button disabled={busy} className="primary" onClick={() => setPractice(true)}>
                    Practice vs bot
                  </button>
                )}
                {user && !saved && (
                  <>
                    <button disabled={busy} onClick={() => save(false)}>
                      Save deck
                    </button>
                    {!deck.casual && (
                      <button disabled={busy} onClick={() => save(true)}>
                        Save &amp; play casual
                      </button>
                    )}
                  </>
                )}
                {saved && !deck.casual && <button onClick={() => setPlay(true)}>Play casual</button>}
              </div>
            )}
          </section>
          {!blocked && !loading && !user && (
            <>
              <p>
                Sign in here to save this deck or play online. Leaving or refreshing clears this preview.
              </p>
              {signIn}
            </>
          )}
          {user && play && saved && (
            <Quick
              uid={user.id}
              decks={[saved]}
              casualDeck={saved.id}
              join={join}
              onQueuedDeck={() => {}}
            />
          )}
        </>
      )}
    </main>
  );
}
