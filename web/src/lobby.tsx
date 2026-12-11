import React, { useEffect, useRef, useState } from 'react';
import type { User, Deck, DeckCard } from './api';
import { api } from './api';

interface CardRow { code: string; name: string; subtitle?: string; fullName?: string; imageUrl?: string }
let cardsCache: CardRow[] | null = null;
async function loadCards(): Promise<CardRow[]> {
  if (!cardsCache) cardsCache = await (await fetch('/cards.json')).json();
  return cardsCache as CardRow[];
}

// Parse a decklist like "4 Card Name" / "4x Name" / "4 Name (SET 012)" lines.
function parseDecklist(text: string, cards: CardRow[]): { cards: DeckCard[]; unmatched: string[] } {
  const byName = new Map<string, CardRow>();
  for (const c of cards) {
    for (const key of [c.fullName, c.name].filter(Boolean) as string[]) {
      byName.set(key.toLowerCase(), c);
    }
  }
  const found = new Map<string, DeckCard>();
  const unmatched: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const m = line.match(/^(\d{1,2})\s*[xX]?\s+(.+)$/);
    if (!m) { unmatched.push(line); continue; }
    const count = Math.min(parseInt(m[1], 10) || 1, 99);
    let name = m[2].trim();
    name = name.replace(/\s*\(([^)]+)\)\s*$/, '').trim(); // strip (SET 123) suffixes
    const hit = byName.get(name.toLowerCase());
    if (!hit) { unmatched.push(line); continue; }
    const prev = found.get(hit.code);
    if (prev) prev.count += count;
    else found.set(hit.code, { code: hit.code, name: hit.name, fullName: hit.fullName, imageUrl: hit.imageUrl, count });
  }
  return { cards: [...found.values()], unmatched };
}

export function Lobby({ user, onEnterRoom }: { user: User; onEnterRoom: (code: string) => void }) {
  const [decks, setDecks] = useState<Deck[]>([]);
  const [deckText, setDeckText] = useState('');
  const [deckName, setDeckName] = useState('');
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const parseRun = useRef(0);

  useEffect(() => { api.decks().then((d) => setDecks(d.decks)).catch(() => {}); }, []);

  async function importDeck() {
    setBusy(true); setError('');
    try {
      const cards = await loadCards();
      const { cards: parsed, unmatched: um } = parseDecklist(deckText, cards);
      setUnmatched(um);
      if (!parsed.length) throw new Error('No cards matched. Check the card names.');
      const name = deckName.trim() || `Deck ${new Date().toLocaleDateString()}`;
      await api.saveDeck(name, parsed, deckText);
      const d = await api.decks();
      setDecks(d.decks);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  async function createRoom() {
    setBusy(true); setError('');
    try {
      const d = await api.createRoom(user.name);
      onEnterRoom(d.code);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  async function joinRoom() {
    const code = joinCode.trim().toUpperCase();
    setBusy(true); setError('');
    try {
      await api.getRoom(code); // 404s if it doesn't exist
      onEnterRoom(code);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <div className="wrap" style={{ paddingTop: 28 }}>
      <h2>Lobby</h2>
      <div className="card">
        <h3>Start or join a match</h3>
        <div className="row">
          <button className="primary" disabled={busy} onClick={createRoom}>Create room</button>
          <span style={{ color: 'var(--muted)' }}>or join with a code:</span>
          <input style={{ width: 150, textTransform: 'uppercase', letterSpacing: 3, fontFamily: 'ui-monospace, monospace' }}
            value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} maxLength={6} placeholder="ABC234" />
          <button disabled={busy || joinCode.trim().length !== 6} onClick={joinRoom}>Join</button>
        </div>
        <div className="error">{error}</div>
      </div>

      <div className="card">
        <h3>Import a deck</h3>
        <p className="note">One card per line: "4 Card Name". Matched against all {1407}+ Riftbound cards.</p>
        <label className="fld">Deck name
          <input value={deckName} onChange={(e) => setDeckName(e.target.value)} placeholder="My deck" />
        </label>
        <label className="fld">Decklist
          <textarea rows={8} value={deckText} onChange={(e) => setDeckText(e.target.value)} placeholder={'4 Ahri, Confident\n3 Jinx, Rebel\n…'} />
        </label>
        <div className="row">
          <button className="primary" disabled={busy || !deckText.trim()} onClick={importDeck}>Import deck</button>
        </div>
        {unmatched.length > 0 && (
          <p className="note" style={{ color: 'var(--danger)' }}>Unmatched lines: {unmatched.slice(0, 8).join('; ')}{unmatched.length > 8 ? '…' : ''}</p>
        )}
      </div>

      <div className="card">
        <h3>Your decks</h3>
        {decks.length === 0 && <p className="note">No decks yet — import one above.</p>}
        {decks.map((d) => (
          <div key={d.id} className="row" style={{ justifyContent: 'space-between', borderBottom: '1px solid var(--border)', padding: '8px 0', cursor: 'pointer' }}
            onClick={() => {
              const next = d.id === selectedDeckId ? null : d.id;
              setSelectedDeckId(next);
              try {
                if (next) localStorage.setItem('riftroom_selected_deck', next);
                else localStorage.removeItem('riftroom_selected_deck');
              } catch { /* private mode */ }
            }}>
            <div>
              <b>{d.name}</b> <span className="note">({d.cards.reduce((a, c) => a + c.count, 0)} cards)</span>
              <div className="decklist">{d.cards.slice(0, 6).map((c) => <span key={c.code}>{c.count}× {c.name}; </span>)}{d.cards.length > 6 ? '…' : ''}</div>
            </div>
            <span className="badge">{selectedDeckId === d.id ? 'loads with your room' : 'available'}</span>
          </div>
        ))}
        <p className="note">Click a deck to set it as the one that loads into your room's deck zone when you connect.</p>
      </div>
    </div>
  );
}
