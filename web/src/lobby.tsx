import {markedChampion} from '../../src/validation';
import {Quick} from './Quick';
import React, { useEffect, useRef, useState } from 'react';
import './lobby.css';
import type { User, Deck, DeckCard } from './api';
import { api } from './api';
import { Directory } from './Directory';

import { Builder, type CatalogCard } from './Builder';
type CardRow = CatalogCard;
let cardsCache: CardRow[] | null = null;
async function loadCards(): Promise<CardRow[]> {
  if (!cardsCache) cardsCache = await (await fetch('/cards.json')).json();
  return cardsCache as CardRow[];
}

// Parse a decklist like "4 Card Name" / "4x Name" / "4 Name (SET 012)" lines.
export function parseDecklist(text: string, cards: CardRow[]): { cards: DeckCard[]; unmatched: string[] } {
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
    const code = m[2].match(/\(([^)]+)\)\s*$/)?.[1];
    const hit = (code && cards.find(c => c.code === code && c.fullName === name)) || byName.get(name.toLowerCase());
    if (!hit) { unmatched.push(line); continue; }
    const prev = found.get(hit.code);
    if (prev) prev.count += count;
    else found.set(hit.code, { code: hit.code, name: hit.name, fullName: hit.fullName, imageUrl: hit.imageUrl, count });
  }
  const rows=[...found.values()];
  const preferred=text.match(/^# Preferred Champion ([\w-]+)\s*$/m)?.[1];
  const lookup=(code:string)=>cards.find(c=>c.code===code);
  const legends=rows.filter(r=>lookup(r.code)?.type==='Legend');
  if(preferred&&legends.length===1&&legends[0].count===1){
    const code=markedChampion(rows.map(r=>({...r,preferred:r.code===preferred})),lookup(legends[0].code),lookup);
    if(code)found.get(code)!.preferred=true;
  }
  return { cards: rows, unmatched };
}

export function Lobby({ user, onEnterRoom }: { user: User; onEnterRoom: (code: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [removing, setRemoving] = useState<Deck | null>(null);
  const [queuedDeck, setQueuedDeck] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<Deck | null>(null);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [deckText, setDeckText] = useState('');
  const [deckName, setDeckName] = useState('');
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const [joinCode, setJoinCode] = useState('');
  const [listed,setListed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [issue, setIssue] = useState('');
  const historyKey = 'riftroom_recent_' + user.id;
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const list = JSON.parse(localStorage.getItem(historyKey) || '[]');
      return Array.isArray(list) ? list.filter(c => /^[A-Z2-9]{6}$/.test(c)).slice(0,3) : [];
    } catch { return []; }
  });

  useEffect(() => {
    if (!loading) return;
    let live = true;
    api.decks().then(({ decks }) => {
      if (!live) return;
      setDecks(decks);
      try { setSelectedDeckId(localStorage.getItem('riftroom_selected_deck')); } catch {}
      setFailed(false);
    }).catch(() => { if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [loading]);

  const active = decks.find(d => d.id === selectedDeckId) || decks[0];
  const locked = busy || loading || failed;
  const code = joinCode.trim().replace(/^https?:\/\/[^#]+#room\//i, '').toUpperCase();
  const valid = /^[A-Z2-9]{6}$/.test(code);

  useEffect(() => {
    if (removing) dialog.current?.showModal();
  }, [removing]);

  async function deleteDeck() {
    if (!removing || busy || removing.id === queuedDeck) return;
    setBusy(true);
    setDeleteError('');
    try {
      await api.deleteDeck(removing.id);
      const remaining = decks.filter(d => d.id !== removing.id);
      setDecks(remaining);
      if (active.id === removing.id) choose(remaining[0]?.id ?? null);
      setNotice('Deleted “' + removing.name + '”.');
      dialog.current?.close();
      setRemoving(null);
      requestAnimationFrame(() => document.getElementById('deck-heading')?.focus());
    } catch (e) {
      setDeleteError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function choose(id: string | null) {
    setNotice('');
    setSelectedDeckId(id);
    try {
      if (id) localStorage.setItem('riftroom_selected_deck', id);
      else localStorage.removeItem('riftroom_selected_deck');
    } catch {}
  }

  async function importDeck() {
    setBusy(true); setIssue(''); setUnmatched([]);
    try {
      const result = parseDecklist(deckText, await loadCards());
      if (result.unmatched.length) {
        setUnmatched(result.unmatched);
        throw new Error('Check these lines before saving your deck.');
      }
      if (!result.cards.length) throw new Error('Enter at least one card.');
      const { deck } = await api.saveDeck(deckName.trim() || 'Deck ' + new Date().toLocaleDateString(), result.cards, deckText);
      setDecks([deck, ...decks].slice(0, 50));
      choose(deck.id);
      setDeckText(''); setDeckName(''); setEditing(false);
    } catch (e) { setIssue((e as Error).message); }
    finally { setBusy(false); }
  }

  async function enter(target?: string) {
    if (locked) return;
    setBusy(true); setError('');
    try {
      if (target) await api.getRoom(target);
      const next = target || (await api.createRoom(user.name,listed)).code;
      if (active) choose(active.id);
      try {
        localStorage.setItem(historyKey, JSON.stringify([next, ...recent.filter(c => c !== next)].slice(0,3)));
      } catch {}
      onEnterRoom(next);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  if (draft) return <Builder initial={draft} load={loadCards} close={() => setDraft(null)}
    saved={deck => {
      setDecks([deck, ...decks.filter(d => d.id !== deck.id)].slice(0, 50));
      choose(deck.id);
      setEditing(false);
      setDraft(null);
    }} />;

  return <main className="wrap lobby">
    <div className="line"><h1>Match lobby</h1><a href="#demo">Try demo</a></div>
    <Quick onQueuedDeck={setQueuedDeck} decks={decks} uid={user.id} join={onEnterRoom}/>
    <div className="setup">
      <section className="library">
        <div className="line">
          <h2 id="deck-heading" tabIndex={-1}>Your decks</h2>
          <button disabled={locked} aria-expanded={editing} onClick={() => setEditing(!editing)}>
            {editing ? 'Close import' : '+ Import deck'}
          </button>
        </div>
        {notice && <p role="status">{notice}</p>}
        <dialog ref={dialog} className="delete-dialog" aria-labelledby="delete-title" aria-describedby="delete-details"
          onCancel={e => { if (busy) e.preventDefault(); else setRemoving(null); }}>
          <h2 id="delete-title">Delete “{removing?.name}”?</h2>
          <p id="delete-details">This permanently removes the saved deck. Matches already started keep their cards.</p>
          {removing && active?.id === removing.id && <p>{decks.length > 1
            ? '“' + decks.find(d => d.id !== removing.id)?.name + '” will become your active deck.'
            : 'You will have no saved decks.'}</p>}
          {deleteError && <p role="alert">{deleteError}</p>}
          <div className="row">
            <button disabled={busy} onClick={() => { dialog.current?.close(); setRemoving(null); }}>Cancel</button>
            <button className="confirm-delete" disabled={busy} onClick={deleteDeck}>{busy ? 'Deleting…' : 'Delete deck'}</button>
          </div>
        </dialog>
        {!editing && <div className="row" style={{marginTop:12}}>
          <button className="primary" disabled={locked} onClick={() => setDraft({id:'', name:'', cards:[]})}>+ Build a deck</button>
          {!locked && <a href="#starfoil">Import from Starfoil</a>}
          {active && <button disabled={locked} onClick={() => setDraft(active)}>Edit active deck</button>}
        </div>}
        {loading ? <p role="status">Loading decks…</p> : failed ?
          <p role="alert">Couldn’t load decks. <button onClick={() => setLoading(true)}>Retry</button></p> :
          editing ? <form className="importer" onSubmit={e => { e.preventDefault(); importDeck(); }}>
            <label className="fld">Deck name<input autoFocus disabled={busy} value={deckName} onChange={e => setDeckName(e.target.value)} placeholder="My deck" /></label>
            <label className="fld">Decklist · one card per line<textarea disabled={busy} rows={7} value={deckText}
              onChange={e => { setDeckText(e.target.value); setUnmatched([]); setIssue(''); }} placeholder={'1 Ahri\n3 Defiant Dance'} /></label>
            {issue && <p role="alert">{issue} {unmatched.join(' · ')}</p>}
            <button className="primary" disabled={busy || !deckText.trim()}>Save and select</button>
          </form> : !decks.length ? <p>Build or import a deck to bring cards to the table, or enter a room without one.</p> :
          <div className="choices">{decks.map(d => {
            const chosen = active.id === d.id;
            const preferred=d.cards.find(c=>c.preferred);
            const image = preferred?.imageUrl||d.cards.find(c => c.imageUrl)?.imageUrl;
            return <div key={d.id} className="deck-entry">
              <button className="choice" disabled={busy} aria-pressed={chosen} onClick={() => choose(d.id)}>
              <span className="cover">{image ? <img src={image} alt="" loading="lazy" onError={e => e.currentTarget.hidden = true} /> : '◇'}</span>
              <span><strong>{d.name}</strong><small>{d.cards.reduce((sum,c) => sum+c.count,0)} cards</small>
                <small>{preferred?'Preferred · '+(preferred.fullName||preferred.name):d.cards.slice(0,3).map(c => c.name).join(' · ')}</small></span>
              <span className="pick">{chosen ? '✓ Active' : 'Select'}</span>
              </button>
              <button className="delete-deck" disabled={locked || queuedDeck === d.id}
                aria-label={'Delete ' + d.name}
                title={queuedDeck === d.id ? 'Cancel your search before deleting this deck' : 'Delete this deck'}
                onClick={() => { setNotice(''); setDeleteError(''); setRemoving(d); }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>
                </svg>
                {queuedDeck === d.id ? 'Queued' : 'Delete'}
              </button>
            </div>;
          })}</div>}
        <Directory locked={locked} join={enter} userId={user.id} />
      </section>
      <aside>
        <section className="launch">
          <h2>Play a match</h2>
          <p aria-live="polite">Active deck <b>{loading ? 'Loading…' : failed ? 'Unavailable' : active?.name || 'No deck'}</b></p>
          <label className="fld">Room visibility
            <select disabled={locked} value={listed?'public':'private'} onChange={e=>setListed(e.target.value==='public')}>
              <option value="private">Private · Invite only</option>
              <option value="public">Public · Casual 1v1</option>
            </select>
          </label>
          <small>{listed ? <>Signed-in players will see <b>{user.name}</b>, can join the open seat or watch the board.</> : 'Unlisted. Anyone with the link or code can join.'}</small>
          <button style={{marginTop:12}} className="primary" disabled={locked} onClick={() => enter()}>Create {listed?'public':'private'} room</button>
          <form onSubmit={e => { e.preventDefault(); if (valid) enter(code); }}>
            <label htmlFor="invite">Room code or invite link</label>
            <div className="line"><input id="invite" placeholder="ABC234" value={joinCode}
              onChange={e => { setJoinCode(e.target.value); setError(''); }} />
              <button disabled={locked || !valid}>Join</button></div>
            {joinCode && !valid && <small>Enter six letters or digits (2–9), or paste a room link.</small>}
          </form>
          {error && <p role="alert">{error}</p>}
        </section>
        {recent.length > 0 && <section className="recent"><h2>Recent rooms</h2>
          {recent.map(c => <button key={c} className="line" disabled={locked} onClick={() => enter(c)}><code>{c}</code> Rejoin →</button>)}
        </section>}
      </aside>
    </div>
  </main>;
}
