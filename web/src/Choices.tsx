import React, { useState, useEffect, useRef } from 'react';
import { choices, rules, validateChoices } from '../../src/advanced';
import { supportNote } from '../../src/support';
import type { GameState, Defs } from './room';
type Props = { game: GameState; userId: string; send: (m: object) => void };
function Panel({ children, close, title }: { children: React.ReactNode; title: string; close?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className="lens lens-modal decision"
      onCancel={(e) => {
        e.preventDefault();
        close?.();
      }}
    >
      <article>
        <h2>{title}</h2>
        {children}
        {close && <button onClick={close}>Cancel</button>}
      </article>
    </dialog>
  );
}
export function Pending({ game, userId, send }: Props) {
  const q = game.decisions![0];
  const [ids, set] = useState<string[]>([]);
  if (q.who !== userId) return <p role="status">Waiting for {game.players[q.who].name} to choose.</p>;
  return (
    <Panel title={q.prompt}>
      <p>Choose {q.count}</p>
      {q.options.map((o, i) => (
        <button
          key={o.id}
          aria-pressed={ids.includes(o.id)}
          onClick={() =>
            set(
              ids.includes(o.id)
                ? ids.filter((x) => x !== o.id)
                : q.count === 1
                  ? [o.id]
                  : [...ids, o.id].slice(-q.count),
            )
          }
        >
          {i + 1}. {o.label}
        </button>
      ))}
      <button
        className="primary"
        disabled={ids.length !== q.count}
        onClick={() => send({ type: 'game_decide', key: q.key, ids })}
      >
        Confirm
      </button>
    </Panel>
  );
}
export function Cast({
  game,
  userId,
  send,
  defs,
  code,
  iid,
  close,
}: Props & { defs: Defs; code: string; iid: string; close: () => void }) {
  const [selected, set] = useState<string[]>([]);
  const [field, setField] = useState<number | null>(null);
  const [amount, pay] = useState(1);
  const lookup = (k: string) => defs[k];
  const options = choices(game, userId, code, iid, lookup);
  const rule = rules[code];
  const err = validateChoices(game, userId, code, iid, lookup, selected, field);
  const mines = rule.effect === 'mines';
  const cap = mines
    ? game.battlefields.flatMap((b) => b.units).filter((u) => u.ownerId === userId && u.code === 'token-bomb')
        .length
    : game.players[userId].runesBoard.length;
  return (
    <Panel title={defs[code].fullName || defs[code].name} close={close}>
      <p>{defs[code].ability}</p>
      <p className="note">{supportNote(defs[code])}</p>
      {options.map((opts, i) => (
        <label key={i}>
          Choose {rule.picks![i].replace(/([A-Z])/g, ' $1').toLowerCase()} {i + 1}
          <select
            value={selected[i] || ''}
            disabled={i > selected.length}
            onChange={(e) => set([...selected.slice(0, i), e.target.value].filter(Boolean))}
          >
            <option value="">
              {!opts.length ? 'No legal options' : i >= (rule.min ?? options.length) ? 'Skip' : 'Select…'}
            </option>
            {opts.map((o) => (
              <option key={o.id} value={o.id} disabled={selected.slice(0, i).includes(o.id)}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {rule.field && (
        <label>
          Battlefield
          <select
            value={field ?? ''}
            onChange={(e) => setField(e.target.value === '' ? null : Number(e.target.value))}
          >
            <option value="">Select…</option>
            {game.battlefields.map((b, i) => (
              <option key={i} value={i}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {(mines || rule.effect === 'powerBlast') && (
        <label>
          {mines ? 'Bombs to kill' : 'Runes to recycle'} ({cap} available)
          <input
            type="number"
            min={mines ? 1 : 0}
            max={cap}
            value={amount}
            onChange={(e) => pay(Number(e.target.value))}
          />
        </label>
      )}
      {err && <p role="status">{err}</p>}
      <button
        className="primary"
        disabled={
          !!err ||
          ((mines || rule.effect === 'powerBlast') &&
            (amount > cap || amount < (mines ? 1 : 0) || !Number.isInteger(amount)))
        }
        onClick={() => {
          send({ type: 'game_play', iid, bfIdx: field, selected, amount });
          close();
        }}
      >
        Cast
      </button>
    </Panel>
  );
}
