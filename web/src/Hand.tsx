import React, { useEffect, useRef, useState } from 'react';
import { rules } from '../../src/advanced';
import { support, supportNote } from '../../src/support';
import type { Defs, GameState } from './room';
import { availability } from './Match';

type Card = GameState['players'][string]['hand'][number];
type Props = {
  champion?: boolean;
  game: GameState;
  userId: string;
  defs: Defs;
  send: (msg: object) => void;
  target: (iid: string, d: Defs[string]) => void;
  discard: boolean;
  choose: (u: Card) => void;
  drag: (iid: string | null) => void;
  busy: boolean;
  fallback: (u: Card) => string;
};

function Portrait({ card, fallback }: { card: Card; fallback: Props['fallback'] }) {
  return (
    <img
      data-card={card.code}
      alt=""
      src={card.imageUrl || fallback(card)}
      onError={(e) => {
        e.currentTarget.src = fallback(card);
      }}
    />
  );
}
export function Hand({
  champion,
  game,
  userId,
  defs,
  send,
  target,
  choose,
  discard,
  drag,
  busy,
  fallback,
}: Props) {
  const [id, select] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const me = game.players[userId];
  const cards = (champion ? me.championZone : me.hand).map((card) => ({
    card,
    hint: availability(game, me, card, defs),
    def: defs[card.code],
  }));
  const current = cards.find((c) => c.card.iid === id);
  const ready = cards.filter((c) => c.hint === 'Ready').length;
  useEffect(() => {
    if (current && !dialog.current?.open) dialog.current?.showModal();
  }, [current?.card.iid]);
  function close() {
    dialog.current?.close();
    select('');
  }
  function play(bfIdx: number | null) {
    close();
    send({ type: 'game_play', iid: id, bfIdx });
  }
  return (
    <section
      className={champion ? 'champion-choice' : 'hand-tray'}
      id={champion ? undefined : 'your-hand'}
      tabIndex={-1}
      aria-label={champion ? 'Your champion' : 'Your hand'}
    >
      {!champion && (
        <header>
          <h3>
            Hand <span>{cards.length}</span>
          </h3>
          <span>
            {discard
              ? 'Select a card to discard'
              : busy
                ? 'Finish choosing a target'
                : ready + ' ready to play'}
          </span>
        </header>
      )}
      <div className={champion ? 'champion-card' : 'hand-cards'} onDragEnd={() => drag(null)}>
        {cards.map(({ card, def, hint }) => (
          <button
            type="button"
            key={card.iid}
            data-piece={card.iid}
            className="hand-card"
            data-hint={discard ? 'Discard' : hint}
            disabled={busy && !discard}
            draggable={!busy && hint === 'Ready' && def?.type === 'Unit'}
            onDragStart={(e) => {
              e.dataTransfer.setData('text/plain', card.iid);
              drag(card.iid);
            }}
            onClick={() => (discard ? choose(card) : select(card.iid))}
          >
            <span className="portrait">
              <Portrait card={card} fallback={fallback} />
              {def?.energy != null && <b aria-label={def.energy + ' energy'}>{def.energy}</b>}
            </span>
            <strong>{def?.fullName || card.name}</strong>
            <small>{discard ? 'Discard' : hint || 'Loading…'}</small>
          </button>
        ))}
        {!cards.length && <p>Your hand is empty.</p>}
      </div>
      {current && (
        <dialog
          ref={dialog}
          className="card-actions"
          aria-label={current.card.name}
          onCancel={() => select('')}
          onClick={(e) => {
            if (e.target === dialog.current) close();
          }}
        >
          <article>
            <Portrait card={current.card} fallback={fallback} />
            <div>
              <header>
                <span>{current.def?.type}</span>
                <button onClick={close}>Close</button>
              </header>
              <h2>{current.def?.fullName || current.card.name}</h2>
              {current.def && (
                <>
                  <strong>
                    {current.def.energy || 0} energy{' '}
                    {current.def.power
                      ? ' · ' + current.def.power + ' ' + current.def.domains.join('/') + ' power'
                      : ''}
                  </strong>
                  <p>{current.def.ability || 'No printed ability.'}</p>
                  <p className="note">
                    {support(current.def)} · {supportNote(current.def)}
                  </p>
                  {current.hint !== 'Ready' ? (
                    <b role="status">
                      {current.hint === 'Wait' ? 'Wait for your next play window.' : current.hint}
                    </b>
                  ) : (
                    <div className="destinations">
                      {current.def.type === 'Spell' ? (
                        rules[current.def.code] ||
                        current.def.needUnit ||
                        current.def.needBf ||
                        current.def.addCost ? (
                          <button
                            className="primary"
                            onClick={() => {
                              close();
                              target(id, current.def);
                            }}
                          >
                            Choose targets
                          </button>
                        ) : (
                          <button className="primary" onClick={() => play(null)}>
                            Cast spell
                          </button>
                        )
                      ) : (
                        <>
                          {(current.def.type === 'Unit' || !current.def.kw?.deploy) && (
                            <button className="primary" onClick={() => play(null)}>
                              Play at base
                            </button>
                          )}
                          {(current.def.type === 'Unit' || !!current.def.kw?.deploy) &&
                            game.battlefields.map((b, i) => (
                              <button key={i} onClick={() => play(i)}>
                                {i + 1} · {b.name}
                              </button>
                            ))}
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </article>
        </dialog>
      )}
    </section>
  );
}
