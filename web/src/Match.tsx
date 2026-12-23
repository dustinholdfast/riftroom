import { planPayment, energyCost } from '../../src/resources';
import { isFighter, might } from '../../src/combat';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameState, Defs } from './room';
import { choices, rules } from '../../src/advanced';
import './match.css';

type Player = GameState['players'][string];
type Piece = Player['hand'][number];
type Props = { game: GameState; userId: string };
function Track({ player, me, active }: { player: Player; me: boolean; active: boolean }) {
  return (
    <div className={'track ' + (me ? 'ally' : 'rival')} data-active={active}>
      <strong>{me ? 'You' : player.name}</strong>
      <b key={player.score}>
        {player.score}
        <small> / 8</small>
      </b>
      <div aria-hidden>
        {Array.from({ length: 8 }, (_, i) => (
          <i key={i} data-lit={i < player.score} />
        ))}
      </div>
    </div>
  );
}
export function MatchBar({ game, userId, send }: { send: (m: object) => void } & Props) {
  const me = game.players[userId],
    first = me || Object.values(game.players)[0],
    other = Object.values(game.players).find((p) => p !== first);
  const actor = game.decisions?.[0]?.who || game.awaiting[0] || game.showdown?.focusId || game.activePlayer;
  const phase = game.decisions?.length
    ? 'Choice'
    : game.chain.length
      ? 'Priority'
      : game.showdown
        ? 'Showdown'
        : game.phase;
  const ready = me && actor === userId && !game.decisions?.length;
  const passing = !!game.chain.length || !!game.showdown;
  return (
    <div className="match-bar">
      <Track player={first} me={!!me} active={actor === first.userId} />
      <div className="turn-dial" role="status">
        <small>
          Turn {game.turn} · {phase}
        </small>
        <strong>
          {actor === userId ? (passing ? 'Your move' : 'Your turn') : game.players[actor]?.name}
        </strong>
      </div>
      {other && <Track player={other} me={false} active={actor === other.userId} />}
      {me && (
        <div className="action-bank">
          <span title="Ready runes">
            {me.runesBoard.filter((r) => !r.exhausted).length} / {me.runesBoard.length} ready
          </span>
          <button
            className="primary"
            disabled={!ready || (!passing && game.phase !== 'main')}
            onClick={() => send({ type: passing ? 'game_pass' : 'game_end_turn' })}
          >
            {game.chain.length ? 'Pass priority' : game.showdown ? 'Pass focus' : 'End turn'}
          </button>
        </div>
      )}
    </div>
  );
}

export function Result({ game, userId }: Props) {
  const winner = game.players[game.winnerId || ''];
  return (
    <section className="match-result">
      <small>Match complete · Turn {game.turn}</small>
      <h1>
        {!winner
          ? 'Game over'
          : !game.players[userId]
            ? winner.name + ' wins'
            : winner.userId === userId
              ? 'Victory'
              : 'Defeat'}
      </h1>
      <div>
        {Object.values(game.players).map((p) => (
          <Track key={p.userId} player={p} active={p === winner} me={p.userId === userId} />
        ))}
      </div>
      <p>Match complete. Review the action log below.</p>
      <details>
        <summary>Match history</summary>
        <div className="chatlog">
          {game.log.map((l, i) => (
            <div key={i}>{l.text}</div>
          ))}
        </div>
      </details>
    </section>
  );
}

export function canTarget(d: Defs[string], unit: Piece, uid: string, defs: Defs, field: boolean) {
  const lookup = (code: string) => defs[code];
  if (isFighter(unit, lookup) === !!d.fx?.some((f) => f.gear)) return false;
  if (d.unitScope === 'friendly' && unit.ownerId !== uid) return false;
  if (d.unitScope === 'enemy' && unit.ownerId === uid) return false;
  if (d.fx?.some((f) => (f.bf && !field) || (f.dom && !lookup(unit.code)?.domains.includes(f.dom))))
    return false;
  const max = d.fx?.find((f) => f.maxMight !== undefined)?.maxMight;
  return max === undefined || might(unit, false, lookup) <= max;
}

// Resource and timing hint only. The worker validates final targets and payment.
export function availability(game: GameState, p: Player, u: Piece, defs: Defs) {
  const d = defs[u.code];
  if (!d) return '';
  if (game.decisions?.length) return 'Choice pending';
  if (
    game.chain.length
      ? game.awaiting[0] !== p.userId || !d.kw?.reaction
      : game.showdown
        ? game.showdown.focusId !== p.userId || !(d.kw?.action || d.kw?.reaction)
        : game.activePlayer !== p.userId || game.phase !== 'main'
  )
    return 'Wait';
  const plan = planPayment(
    p,
    { ...d, energy: energyCost(d, p) },
    [...p.base, ...game.battlefields.flatMap((b) => b.units)],
    !!game.showdown,
    (code) => defs[code],
  );
  if (plan.error) return plan.error;
  if (d.type === 'Spell' && !d.fx?.length) return 'Manual';
  const lookup = (code: string) => defs[code];
  const fields = game.battlefields.flatMap((b) => b.units);
  const board = [...fields, ...Object.values(game.players).flatMap((x) => x.base)];
  if (d.addCost && !board.some((x) => isFighter(x, lookup) && x.ownerId === p.userId && !x.exhausted))
    return 'Need ready unit';
  if (d.needUnit && !board.some((x) => canTarget(d, x, p.userId, defs, fields.includes(x))))
    return 'No target';
  if (
    game.chain.at(-1)?.equipIid &&
    (d.fx?.some((f) => f.k === 'counter') ||
      ['cheapCounter', 'stealSpell'].includes(rules[u.code]?.effect || ''))
  )
    return 'No spell';
  const top = defs[game.chain.at(-1)?.code || ''];
  if (top && d.fx?.some((f) => f.k === 'counter')) {
    if (d.code === 'ogn-045-298' && ((top.energy || 0) > 4 || (top.power || 0) > 1))
      return 'Over cost limit';
    if (d.code === 'rad-041-167' && (top.power || 0) < 2) return 'Needs 2+ power spell';
  }
  if (rules[u.code]?.effect === 'combatBlast' && !game.showdown) return 'Needs combat';
  if (rules[u.code]?.effect === 'cheapCounter' && (top?.energy || 0) > 4) return 'Over cost limit';
  const rule = rules[u.code];
  if (rule) {
    const opts = choices(game, p.userId, u.code, u.iid, (k) => defs[k]);
    const n = rule.min ?? opts.length;
    if (
      opts.slice(0, n).some((list) => !list.length) ||
      new Set(opts.slice(0, n).flatMap((l) => l.map((x) => x.id))).size < n
    )
      return 'No target';
  }
  if (
    (!game.chain.length || game.chain.at(-1)?.equipIid) &&
    (d.fx?.some((f) => f.k === 'counter') || ['cheapCounter', 'stealSpell'].includes(rule?.effect))
  )
    return 'Needs spell';
  return 'Ready';
}

function playNoise(ctx: AudioContext) {
  if (ctx.state !== 'running') return;
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.12), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++)
    samples[i] = (Math.random() - 0.5) * 0.1 * Math.pow(1 - i / samples.length, 3);
  const sound = ctx.createBufferSource();
  sound.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.frequency.value = 1800;
  sound.connect(filter).connect(ctx.destination);
  sound.start();
}
export function useTableSettings() {
  const [sound, setSound] = useState(false);
  const [motion, setMotion] = useState(() => localStorage.getItem('riftroom-still') !== 'true');
  const [system, update] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const audio = useRef<AudioContext>();
  useEffect(() => {
    const m = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => update(m.matches);
    m.addEventListener('change', sync);
    return () => {
      m.removeEventListener('change', sync);
      void audio.current?.close();
    };
  }, []);
  const toggle = async () => {
    if (sound) {
      setSound(false);
      return;
    }
    const ctx = (audio.current ??= new AudioContext());
    await ctx.resume();
    playNoise(ctx);
    setSound(true);
  };
  return {
    still: system || !motion,
    ctx: sound ? audio.current : undefined,
    controls: (
      <>
        {typeof AudioContext !== 'undefined' && (
          <button aria-pressed={sound} onClick={toggle}>
            Sound {sound ? 'on' : 'off'}
          </button>
        )}
        <button
          aria-pressed={motion && !system}
          disabled={system}
          onClick={() => {
            localStorage.setItem('riftroom-still', String(motion));
            setMotion(!motion);
          }}
        >
          Motion {system ? 'reduced' : motion ? 'on' : 'off'}
        </button>
      </>
    ),
  };
}

function positions(root: HTMLElement) {
  const map = new Map<string, { x: number; y: number; area: string; el: HTMLElement }>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-piece],.me .z-maindeck')) {
    const r = el.getBoundingClientRect();
    const area =
      el.closest<HTMLElement>('[data-field]')?.dataset.field ??
      (el.closest('.handrow,.hand-cards') ? 'hand' : el.closest('.z-champ') ? 'champ' : 'base');
    map.set(el.dataset.piece || 'deck', {
      el,
      x: r.left + r.width / 2 + scrollX,
      y: r.top + r.height / 2 + scrollY,
      area,
    });
  }
  return map;
}
export function useTableFeedback(game: GameState, userId: string, still: boolean, ctx?: AudioContext) {
  const root = useRef<HTMLDivElement>(null);
  const previous = useRef<GameState>();
  const snapshot = useRef<ReturnType<typeof positions>>();
  const [notice, notify] = useState('');
  const timeout = useRef<number>();
  useEffect(() => () => clearTimeout(timeout.current), []);
  useLayoutEffect(() => {
    const node = root.current;
    const old = previous.current,
      from = snapshot.current;
    previous.current = game;
    if (!node || game.status !== 'playing') {
      snapshot.current = undefined;
      return;
    }
    const now = positions(node);
    snapshot.current = now;
    const refresh = () => {
      snapshot.current = positions(node);
    };
    const observer = new ResizeObserver(refresh);
    observer.observe(node);
    const cleanup = () => observer.disconnect();
    if (!old || old === game || !from || old.status !== 'playing' || game.turn < old.turn) return cleanup;
    const latest = game.impacts?.at(-1)?.id;
    if (latest && old.impacts?.some((e) => e.id === latest) && latest !== old.impacts.at(-1)?.id)
      return cleanup;
    let changed = false;
    for (const [key, to] of now) {
      if (key === 'deck') continue;
      const start = from.get(key) ?? (to.area === 'hand' ? from.get('deck') : undefined);
      if (!start || start.area === to.area) continue;
      changed = true;
      if (!still)
        to.el.animate(
          [
            {
              transform:
                'translate(' + (start.x - to.x) + 'px,' + (start.y - to.y) + 'px) scale(.76) rotate(-6deg)',
              opacity: 0.45,
            },
            { transform: 'none', opacity: 1 },
          ],
          { duration: 370, easing: 'cubic-bezier(.2,.72,.26,1)' },
        );
    }
    const messages: string[] = [];
    if (old.turn !== game.turn)
      messages.push(
        (game.activePlayer === userId ? 'Your turn' : game.players[game.activePlayer].name + '’s turn') +
          ' · ' +
          game.turn,
      );
    game.battlefields.forEach((b, i) => {
      if (b.controllerId === old.battlefields[i]?.controllerId) return;
      messages.push(
        b.name +
          ' · ' +
          (b.controllerId === userId ? 'You control' : game.players[b.controllerId || '']?.name || 'Open'),
      );
      changed = true;
    });
    const oldIds = new Set(old.impacts?.map((x) => x.id));
    for (const impact of game.impacts || []) {
      if (oldIds.has(impact.id)) continue;
      const pos = now.get(impact.iid) || from.get(impact.iid);
      if (!pos) continue;
      const text = (impact.delta > 0 ? '+' : '') + impact.delta;
      messages.push(impact.name + ' ' + text);
      changed = true;
      const chip = document.createElement('span');
      chip.className = 'impact ' + (impact.delta > 0 ? 'heal' : '');
      chip.textContent = text;
      chip.style.left = pos.x + 'px';
      chip.style.top = pos.y - 20 + 'px';
      document.body.appendChild(chip);
      if (!still)
        chip.animate([{ translate: '0 0' }, { translate: '0 -38px', opacity: 0 }], {
          duration: 1100,
          easing: 'ease-out',
        });
      window.setTimeout(() => chip.remove(), 1100);
    }
    const top = game.chain.at(-1);
    if (top && top.id !== old.chain.at(-1)?.id) {
      changed = true;
      if (top.ownerId !== userId) messages.push(game.players[top.ownerId].name + ' cast ' + top.name);
    }
    for (const p of Object.values(game.players)) {
      if (p.userId === userId) continue;
      const before = old.players[p.userId];
      if (!before) continue;
      const prior = new Set(
        [...before.base, ...old.battlefields.flatMap((b) => b.units)].map((u) => u.iid),
      );
      const played = [...p.base, ...game.battlefields.flatMap((b) => b.units)].find(
        (u) => u.ownerId === p.userId && !prior.has(u.iid),
      );
      if (played) {
        messages.push(p.name + ' played ' + played.name);
        changed = true;
      } else if (p.hand.length > before.hand.length)
        messages.push(p.name + ' gained ' + (p.hand.length - before.hand.length) + ' in hand');
      else {
        const moved = game.battlefields.find((bf, i) =>
          bf.units.some(
            (u) =>
              u.ownerId === p.userId &&
              prior.has(u.iid) &&
              !old.battlefields[i]?.units.some((x) => x.iid === u.iid),
          ),
        );
        if (moved) messages.push(p.name + ' moved to ' + moved.name);
      }
    }
    if (changed && ctx) playNoise(ctx);
    if (messages.length) {
      notify(messages.slice(0, 3).join('  •  '));
      clearTimeout(timeout.current);
      timeout.current = window.setTimeout(() => notify(''), 3000);
    }
    return cleanup;
  }, [game, still, ctx, userId]);
  return { root, notice };
}

export function Aim({ source }: { source: string }) {
  const path = useRef<SVGPathElement>(null);
  useEffect(() => {
    const move = (e: PointerEvent | DragEvent) => {
      const start = Array.from(document.querySelectorAll<HTMLElement>('[data-piece]')).find(
        (el) => el.dataset.piece === source,
      );
      const p = path.current;
      if (!p || !start) return;
      const r = start.getBoundingClientRect(),
        x = r.left + r.width / 2,
        y = r.top + r.height / 2;
      const tx = e.clientX,
        ty = e.clientY;
      p.setAttribute(
        'd',
        'M ' +
          x +
          ' ' +
          y +
          ' Q ' +
          (x + (tx - x) * 0.45 + 40) +
          ' ' +
          (y + (ty - y) * 0.5) +
          ' ' +
          tx +
          ' ' +
          ty,
      );
    };
    const clear = () => path.current?.removeAttribute('d');
    window.addEventListener('pointermove', move);
    window.addEventListener('dragover', move);
    window.addEventListener('scroll', clear, true);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('dragover', move);
      window.removeEventListener('scroll', clear, true);
    };
  }, [source]);
  return (
    <svg className="aim" aria-hidden>
      <defs>
        <marker id="aim-tip" orient="auto" markerWidth="8" markerHeight="8" refX="7" refY="4">
          <path d="M0 0L8 4L0 8L2 4Z" fill="#ffda89" />
        </marker>
      </defs>
      <path
        ref={path}
        stroke="#ffda89"
        strokeWidth="2.5"
        strokeDasharray="6 5"
        markerEnd="url(#aim-tip)"
        fill="none"
      />
    </svg>
  );
}
