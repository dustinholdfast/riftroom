import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { equipPrice, gearText, additionalMight } from '../../src/equipment';
import { planPayment } from '../../src/resources';
import { isFighter, might } from '../../src/combat';
import type { GameState, Defs } from './room';
import './equipment.css';

type Piece = GameState['players'][string]['base'][number];
type Pick = { gear: string; host?: string };
type Props = {
  game: GameState;
  defs: Defs;
  userId: string;
  send: (action: object) => void;
  active: boolean;
  pick: Pick | null;
  choose: React.Dispatch<React.SetStateAction<Pick | null>>;
  target: (u: Piece) => boolean;
  select: (u: Piece) => void;
};
const Context = createContext<(Props & { board: Piece[]; units: Piece[] }) | null>(null);

export function EquipmentTable(props: Props & { children: React.ReactNode }) {
  const { game, defs, userId, pick, choose, active } = props;
  const board = [
    ...Object.values(game.players).flatMap((p) => p.base),
    ...game.battlefields.flatMap((b) => b.units),
  ];
  const units = board.filter((u) => u.ownerId === userId && isFighter(u, (k) => defs[k]));
  const gear = board.find((u) => u.iid === pick?.gear && !u.attached);
  const host = units.find((u) => u.iid === pick?.host);
  useEffect(() => {
    if (pick && (!active || !gear || !units.length)) choose(null);
  }, [pick, active, gear, units.length, choose]);
  return (
    <Context.Provider value={{ ...props, board, units }}>
      {gear &&
        active &&
        (host ? (
          <Payment key={gear.iid + host.iid} gear={gear} host={host} />
        ) : (
          <section className="equip-bar">
            <span>
              <b>{gear.name}</b> · Choose one of your units at base or on a battlefield.
            </span>
            <button onClick={() => choose(null)}>Cancel</button>
          </section>
        ))}
      {props.children}
    </Context.Provider>
  );
}

export function useEquipment(u: Piece) {
  const ctx = useContext(Context);
  if (!ctx) return {};
  const { active, defs, userId, units, pick, choose } = ctx;
  const source = active && u.ownerId === userId && !u.attached && equipPrice(defs[u.code]);
  const eligible = active && pick && units.includes(u);
  const start = () => choose({ gear: u.iid });
  const select = eligible ? () => choose({ ...pick!, host: u.iid }) : undefined;
  const drag =
    source && units.length
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.stopPropagation();
            e.dataTransfer.setData('application/x-riftgear', u.iid);
            start();
          },
          onDragEnd: () => choose((prev) => (prev?.host ? prev : null)),
        }
      : select
        ? {
            onDragOver: (e: React.DragEvent) => {
              e.preventDefault();
              e.stopPropagation();
            },
            onDrop: (e: React.DragEvent) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer.getData('application/x-riftgear') === pick?.gear) select();
            },
          }
        : {};
  const action =
    source && !pick ? (
      <>
        <button
          className="equip-action"
          disabled={!units.length}
          onClick={start}
          title={units.length ? source.label : 'Play a unit first'}
        >
          Equip
        </button>
        {u.code === 'sfd-090-221' && (
          <button
            className="equip-action"
            onClick={() => {
              if (
                window.confirm(
                  'Pay 3 Energy and 1 Mind Power and banish The Zero Drive to replay the units it banished at base?',
                )
              )
                ctx.send({ type: 'game_drive', iid: u.iid });
            }}
          >
            Replay units
          </button>
        )}
      </>
    ) : null;
  const gear = ctx.board.filter((g) => g.attached === u.iid);
  const stack = gear.length ? (
    <div className="equip-stack">
      {gear.map((g) => {
        const aim = ctx.target(g);
        const bonus = defs[g.code]?.might || 0;
        return (
          <button
            key={g.iid}
            data-card={g.code}
            data-piece={g.iid}
            data-inspect={aim ? undefined : true}
            data-aim={aim || undefined}
            onClick={aim ? () => ctx.select(g) : undefined}
            title={[g.name + ' · +' + bonus + ' printed Might', gearText[g.code]]
              .filter(Boolean)
              .join(' · ')}
          >
            <span>{g.name}</span>
            <b>+{bonus}</b>
          </button>
        );
      })}
    </div>
  ) : null;
  return { drag, action, select, stack };
}

function Payment({ gear, host }: { gear: Piece; host: Piece }) {
  const { game, defs, userId, board, units, choose, send } = useContext(Context)!;
  const [selected, set] = useState<string[]>([]);
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const p = game.players[userId],
    def = defs[gear.code];
  const current = might(host, false, (k) => defs[k]);
  const pair = game.battlefields.some(
    (b) =>
      b.units.includes(host) &&
      b.units.filter((u) => units.includes(u) && !selected.includes(u.iid)).length === 2,
  );
  const bonus = (def.might || 0) + additionalMight(gear.code, true, p.xp || 0, pair);
  const price = equipPrice(def, current, !!selected.length)!;
  const { extra, energy, power, domains, alternative } = price;
  const plan = planPayment(
    p,
    { ...def, energy, power, domains },
    board,
    false,
    (k) => defs[k],
    units.find((u) => u.iid === selected[0]),
  );
  const location = (u: Piece) => game.battlefields.find((b) => b.units.includes(u))?.name || 'Base';
  const problem =
    extra === 'kill' && !selected.length
      ? 'Choose another unit to kill.'
      : extra === 'recycle' && selected.length !== 2
        ? 'Choose two cards to recycle.'
        : extra === 'xp' && !p.xp
          ? 'Need 1 XP.'
          : 'error' in plan
            ? plan.detail || plan.error
            : null;
  return (
    <dialog className="equip-pay" aria-labelledby="equip-title" ref={modal} onCancel={() => choose(null)}>
      <h2 id="equip-title">Equip {gear.name}</h2>
      <p>
        {defs[host.code]?.fullName || host.name} · {location(host)}
      </p>
      <p>
        <b>
          {current} → {current + bonus} Might
        </b>
      </p>
      {gearText[gear.code] && <p>{gearText[gear.code]}</p>}
      {(alternative || extra === 'kill') && (
        <label className="fld">
          {alternative ? 'Payment' : 'Sacrifice'}
          <select value={selected[0] || ''} onChange={(e) => set(e.target.value ? [e.target.value] : [])}>
            <option value="">{alternative ? 'Pay 1 Power of any domain' : 'Choose another unit'}</option>
            {units
              .filter((u) => (alternative ? !u.exhausted : u !== host))
              .map((u, i) => (
                <option key={u.iid} value={u.iid}>
                  {i + 1}. {alternative ? 'Exhaust' : 'Kill'} {defs[u.code]?.fullName || u.name} ·{' '}
                  {location(u)}
                </option>
              ))}
          </select>
        </label>
      )}
      {extra === 'recycle' && (
        <fieldset>
          <legend>Recycle two cards</legend>
          {p.trash.map((c) => (
            <label key={c.iid}>
              <input
                type="checkbox"
                checked={selected.includes(c.iid)}
                disabled={selected.length >= 2 && !selected.includes(c.iid)}
                onChange={(e) =>
                  set(e.target.checked ? [...selected, c.iid] : selected.filter((i) => i !== c.iid))
                }
              />
              {defs[c.code]?.fullName || c.name}
            </label>
          ))}
        </fieldset>
      )}
      <p>Cost · {price.label}</p>
      {problem ? (
        <p role="alert">{problem}</p>
      ) : (
        plan.ready && (
          <p className="note">
            {[
              plan.ready.length ? 'Exhaust ' + plan.ready.length + ' rune(s)' : '',
              ...plan.taps.map((t) => 'Exhaust ' + t.name),
              plan.tapLegend ? 'Exhaust Legend' : '',
              ...plan.gold.map(() => 'Spend Gold'),
              ...plan.recycle.map((r) => 'Recycle ' + r.domain + ' Rune'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )
      )}
      <div className="row">
        <button onClick={() => choose(null)}>Cancel</button>
        <button
          className="primary"
          disabled={!!problem}
          onClick={() => {
            send({ type: 'game_equip', iid: gear.iid, targetIid: host.iid, selected });
            choose(null);
          }}
        >
          Confirm Equip
        </button>
      </div>
    </dialog>
  );
}
