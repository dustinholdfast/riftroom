import React, { useEffect, useState } from 'react';
import type { User } from './api';
import { api } from './api';
import { Lobby } from './lobby';
import { RoomView } from './room';

import { Tour } from './Tour';

const Practice=React.lazy(()=>import('./Practice'));
const Coverage=React.lazy(()=>import('./Coverage'));
const Starfoil = React.lazy(() => import('./StarfoilImport'));
type Route = {page:'starfoil'; claim:string} | {page:'coverage'} | {page:'practice'} | { page: 'demo' } | { page: 'home' } | { page: 'lobby' } | { page: 'room'; code: string };

function parseHash(): Route {
  const h = location.hash.replace(/^#/, '');
  if (h === 'starfoil' || h.startsWith('starfoil/')) return {page:'starfoil', claim:h.slice(9)};
  const m = h.match(/^room\/([A-Z2-9]{6})$/);
  if (m) return { page: 'room', code: m[1] };
  if(h==='coverage')return {page:'coverage'};
  if(h==='practice')return {page:'practice'};
  if (h === 'demo') return { page: 'demo' };
  if (h === 'lobby') return { page: 'lobby' };
  return { page: 'home' };
}

export function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [signError, setSignError] = useState('');

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    addEventListener('hashchange', onHash);
    api.me().then((d) => setUser(d.user)).catch(() => setUser(null)).finally(() => setLoading(false));
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const go = (hash: string) => {
    location.hash = hash;
    setRoute(parseHash());
  };

  async function signOut() {
    await api.logout();
    setUser(null);
    go('');
  }

  return (
    <>
      {import.meta.env.MODE==='sandbox'&&<div className="preview-notice">Private preview · Temporary accounts and match results · No email sent</div>}
      <header className="topbar">
        <a className="brand" aria-label="Riftground home" href="#/" onClick={(e) => { e.preventDefault(); go(''); }}>
          <picture>
            {user && <source media="(max-width: 520px)" srcSet="/riftground-touch.png" />}
            <img src="/riftground.webp" alt="Riftground" width="192" height="64" />
          </picture>
        </a>
        <nav className="row">
          {user && (
            <>
              <span className="badge" title={user.name}>{user.name}</span>
              <button onClick={() => go('lobby')}>Lobby</button>
              <button onClick={signOut}>Sign out</button>
            </>
          )}
          {!user && !loading && route.page!=='starfoil' && <button className="primary" onClick={() => go('lobby')}>Sign in</button>}
        </nav>
      </header>

      {route.page==='starfoil' && <React.Suspense fallback={<p className="wrap">Opening Starfoil…</p>}>
        <Starfoil key={route.claim} claim={route.claim} user={user} loading={loading}
          signIn={<SignIn onSignedIn={setUser} error={signError} setError={setSignError} />}
          join={code=>go('room/'+code)} />
      </React.Suspense>}
      {route.page==='coverage'&&<React.Suspense fallback={<p className="wrap">Loading coverage…</p>}><Coverage/></React.Suspense>}
      {route.page==='practice'&&<React.Suspense fallback={<p className="wrap">Preparing practice…</p>}><Practice/></React.Suspense>}
      {route.page === 'demo'  && <Tour signedIn={!!user} onFinish={() => go('lobby')} />}
      {route.page === 'home' && <Home user={user} onEnter={() => go('lobby')} />}
      {route.page === 'lobby' && (loading ? <p className="wrap">Loading…</p> : !user
        ? <SignIn onSignedIn={(u) => { setUser(u); go('lobby'); }} error={signError} setError={setSignError} />
        : <Lobby user={user} onEnterRoom={(code) => go(`room/${code}`)} />)}
      {route.page === 'room' && (loading ? <p className="wrap">Loading…</p> : !user
        ? <SignIn onSignedIn={(u) => { setUser(u); go(`room/${route.code}`); }} error={signError} setError={setSignError} />
        : <RoomView key={route.code} code={route.code} user={user} />)}

      <footer>
        Riftground is an unofficial fan-made simulator. Riftbound and League of Legends are owned by Riot Games.
        Riot Games does not endorse or sponsor this project. Card data and artwork © Riot Games, used under Riot's fan-content policy.
      </footer>
    </>
  );
}

function Home({ user, onEnter }: { user: User | null; onEnter: () => void }) {
  return (
    <div>
      <section className="hero">
        <h1>Play Riftbound online, together.</h1>
        <p>
          Riftground is an unofficial fan-made Riftbound simulator. Practice against a bot without signing in,
          or sign in for casual matches, ranked play and private tables.
        </p>
        <div className="play-actions"><a className="tour-link" href="#demo">Learn the controls</a> <a className="tour-link" href="#practice">Practice vs bot</a>
        <button className="primary" onClick={onEnter}>{user ? 'Go to lobby' : 'Sign in to play online'}</button></div>
        <div className="features wrap">
          <div className="feature"><h3>Quick Play</h3><p>Find a casual or ranked opponent. Choose a starter or bring a saved deck.</p></div>
          <div className="feature"><h3>Deck builder</h3><p>Import a list and see which cards need manual play before you start.</p><a href="#starfoil">Import from Starfoil</a> · <a href="#coverage">Explore card coverage →</a></div>
          <div className="feature"><h3>Private tables</h3><p>Share a six-character code with a signed-in friend to play your own decks.</p></div>
          <div className="feature"><h3>Match history</h3><p>Resume a Quick Play match or review the board at the end of each turn.</p></div>
        </div>
      </section>
    </div>
  );
}

function SignIn({ onSignedIn, error, setError }: { onSignedIn: (u: User) => void; error: string; setError: (s: string) => void }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [notice, setNotice] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  async function requestCode() {
    setBusy(true); setError('');
    try {
      const d = (await api.requestCode(email)) as { sent: boolean; previewCode?:string };
      setCodeSent(true);
      if (d.sent) setCode('');
      setNotice(import.meta.env.MODE==='sandbox' && d.previewCode?'Preview code · '+d.previewCode : d.sent ? 'Check your inbox. The code expires in 10 minutes.' : 'Use the latest email or wait 45 seconds before resending.');
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  async function verify() {
    setBusy(true); setError('');
    try {
      const d = (await api.verify(email, code, name)) as { ok: boolean; user: User };
      onSignedIn(d.user);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  return (
    <div className="wrap" style={{ maxWidth: 420, paddingTop: 48 }}>
      <div className="card">
        <h2>Sign in</h2>
        <p className="note">{import.meta.env.MODE==='sandbox'?'Preview only · Use player@example.test or another @example.test address. Your code will appear here.':'Email code sign-in — no password.'}</p>
        <label className="fld">Email
          <input type="email" disabled={busy} autoComplete="email" value={email} onChange={(e) => {setEmail(e.target.value);setCodeSent(false);setCode('');setError('')}} placeholder="you@example.com" />
        </label>
        {codeSent && (
          <>
            <label className="fld">Display name (first sign-in only)
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your table name" maxLength={32} />
            </label>
            <label className="fld">6-digit code
              <input autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g,''))} maxLength={6} inputMode="numeric" />
            </label>
            <p className="note" role="status">{notice}</p>
          </>
        )}
        <div className="error">{error}</div>
        <div className="row">
          {!codeSent
            ? <button className="primary" disabled={busy || !email} onClick={requestCode}>Send code</button>
            : <>
                <button className="primary" disabled={busy || code.length !== 6} onClick={verify}>Verify &amp; sign in</button>
                <button disabled={busy} onClick={requestCode}>Resend</button>
              </>}
        </div>
      </div>
    </div>
  );
}
