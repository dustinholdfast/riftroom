import React, { useEffect, useRef, useState } from 'react';
import './tour.css';

const decks = [
  { name: 'Solar watch', card: 'Dawn keeper', symbol: '☀', tone: 'sun' },
  { name: 'Tidal court', card: 'Pearl diver', symbol: '☾', tone: 'moon' },
];
const steps = ['Choose a deck', 'Create a room', 'Invite a friend', 'Draw a card', 'Move to the battlefield', 'Flip your card', 'You’re ready'];
const tips = [
  'Pick a practice deck. In the lobby, you can import your own decklist and select it before playing.',
  'Check the active deck, then create a practice room. This demo stays in your browser.',
  'In a live room, share the six-character code with a friend. Here, invite Mira to practice with you.',
  'You’re at a freeform table. Select Draw 1 to take the top card into your hand.',
  'Double-click your card in Hand to move it, or use the demo’s move button.',
  'Select the card on the battlefield once to turn it face down.',
  'You’ve practiced the freeform controls. For a live match, import a deck, create a room and share its code.',
];

export function Tour({signedIn, onFinish}: {signedIn: boolean; onFinish: () => void}) {
  const [step, setStep] = useState(0);
  const [deck, select] = useState(decks[0]);
  const [down, flip] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [step]);
  const done = step === steps.length - 1;
  const restart = () => { flip(false); setStep(0); };
  function card(d: typeof deck, back = false) {
    return <span className={'specimen ' + (back ? 'back' : d.tone)}>
      <span aria-hidden="true">{back ? '◇' : d.symbol}</span>
      {back ? 'Face down' : d.card}
    </span>;
  }
  return <main className="tour wrap">
    <div className="tour-nav"><strong>Practice table</strong><a href={signedIn ? '#lobby' : '#/'}>Exit demo</a></div>
    <div className="tour-grid">
      <section className="lesson">
        <small>{done ? 'COMPLETE' : 'STEP ' + (step + 1) + ' OF 6'}</small>
        <progress value={step} max={6} aria-label="Completed steps" />
        <h1 tabIndex={-1} ref={heading}>{steps[step]}</h1>
        <p>{tips[step]}</p>
        {done && <button className="primary" onClick={onFinish}>{signedIn ? 'Go to lobby' : 'Sign in to play'}</button>}
        {step > 0 && <button className="reset-tour" onClick={restart}>Start over</button>}
      </section>
      <section className="practice" aria-label="Practice room">
        {step === 0 ? <div className="samples">{decks.map(d =>
          <button key={d.name} onClick={() => { select(d); setStep(1); }}>{card(d)}<strong>{d.name}</strong></button>
        )}</div> : step === 1 ? <div className="samples"><div>{card(deck)}<p>Active deck · <b>{deck.name}</b></p>
          <button className="primary" onClick={() => setStep(2)}>Create room</button></div></div> :
        <>
          <div className="tour-nav"><span>Demo room <b>DEMO42</b></span><span>{step >= 3 ? '● Mira joined' : 'Waiting for guest'}</span></div>
          <div className="mat">
            <div>Battlefield
              {step >= 5 && <button className="piece" aria-label={down ? 'Turn face up' : 'Turn face down'} onClick={() => { flip(!down); setStep(6); }}>{card(deck,down)}</button>}
            </div>
            <div>Hand
              {step === 4 && <button className="piece" aria-label="Card in hand" onClick={() => flip(!down)} onDoubleClick={() => { flip(false); setStep(5); }}>{card(deck,down)}</button>}
            </div>
          </div>
          <div className="tour-nav"><span>{deck.name} · Deck ({step >= 4 ? 4 : 5})</span>
            {step === 2 && <button className="primary" onClick={() => setStep(3)}>Invite Mira</button>}
            {step === 3 && <button className="primary" onClick={() => setStep(4)}>Draw 1</button>}
            {step === 4 && <button className="primary" onClick={() => { flip(false); setStep(5); }}>Move to battlefield</button>}
            {step >= 5 && <span aria-live="polite">{down ? 'Face down' : 'Face up'}</span>}
          </div>
        </>}
      </section>
    </div>
    <p className="note">Sample cards and simulated guest · No live room or invitation is created.</p>
  </main>;
}
