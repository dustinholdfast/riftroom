import {role,legendChampion,signatureOwner} from '../../src/validation';
import {support,supportNote} from '../../src/support';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './inspection.css';

type Card = {
  code: string;
  name: string;
  fullName?: string;
  imageUrl?: string;
  domains?: string[];
  type?: string;
  ability?: string;
  energy?: number | null;
  power?: number | null;
  might?: number | null;
  kw?: Record<string, unknown>;
};
const label = (c: Card) => c.fullName || c.name;
function Details({ card: c }: { card: Card }) {
  const def={...c,type:c.type||'',domains:c.domains||[]};
  const kind=role(def);
  const keywords = Object.keys(c.kw || {}).filter((k) => c.kw?.[k]);
  return (
    <section className="lens-copy">
      {kind&&<strong>{[kind,kind==='Legend'?legendChampion(c.name):signatureOwner(def)].filter(Boolean).join(' · ')}</strong>}
      <strong>{[c.type, ...(c.domains || []), c.code].filter(Boolean).join(' · ')}</strong>
      <div>
        {(['energy', 'power', 'might'] as const).map(
          (k) =>
            c[k] != null && (
              <span key={k}>
                {k} {c[k]}
              </span>
            ),
        )}
      </div>
      {keywords.length > 0 && <b>{keywords.join(' · ')}</b>}
      <p data-support={support(c)}>{support(c)} · {supportNote(c)}</p>
      <p>{c.ability || 'No ability text available.'}</p>
    </section>
  );
}
function Art({ card }: { card: Card }) {
  const [failed, set] = useState(false);
  return card.imageUrl && !failed ? (
    <img src={card.imageUrl} alt={label(card)} onError={() => set(true)} />
  ) : (
    <Details card={card} />
  );
}
function Viewer({
  card,
  close,
  pin,
  add,
}: {
  card: Card;
  close: () => void;
  pin: () => void;
  add?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const swipe = useRef<number | null>(null);
  const [text, setText] = useState(false);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="lens lens-modal"
      aria-label={'Inspect ' + label(card)}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onTouchStart={(e) => {
        swipe.current = e.touches.length === 1 && !ref.current?.scrollTop ? e.touches[0].clientY : null;
      }}
      onTouchEnd={(e) => {
        if (
          swipe.current != null &&
          e.changedTouches[0].clientY - swipe.current > 85 &&
          (window.visualViewport?.scale ?? 1) <= 1
        )
          close();
        swipe.current = null;
      }}
    >
      <header>
        <button aria-pressed={text} onClick={() => setText(!text)}>
          {text ? 'Artwork' : 'Read text'}
        </button>
        <button className="lens-pin" onClick={pin}>
          Pin
        </button>
        <button onClick={close}>Close ×</button>
      </header>
      <article>
        <h2>{label(card)}</h2>
        {text ? <Details card={card} /> : <Art card={card} />}
        {add && (
          <button className="primary" onClick={add}>
            Add to deck
          </button>
        )}
      </article>
    </dialog>
  );
}

export function useInspection(
  cards: Card[],
  selecting = false,
  selected?: () => void,
  add?: (code: string) => void,
) {
  const [active, open] = useState<Card>();
  const [peek, show] = useState<{ card: Card; box: DOMRect }>();
  const [pinned, pin] = useState<Card>();
  const [left, flip] = useState(false);
  const timer = useRef<number>();
  const touch = useRef<{ x: number; y: number }>();
  const held = useRef(false);
  const cancel = () => {
    clearTimeout(timer.current);
    touch.current = undefined;
  };
  const clear = () => {
    cancel();
    show(undefined);
  };
  const inspect = (c: Card) => {
    clear();
    selected?.();
    open(c);
  };
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clear();
        if (!document.querySelector('dialog[open]')) pin(undefined);
      }
    };
    window.addEventListener('keydown', keys);
    window.addEventListener('scroll', clear, true);
    window.addEventListener('resize', clear);
    return () => {
      cancel();
      window.removeEventListener('keydown', keys);
      window.removeEventListener('scroll', clear, true);
      window.removeEventListener('resize', clear);
    };
  }, []);
  function find(target: EventTarget | null) {
    const el = target instanceof Element ? target.closest<HTMLElement>('[data-card]') : null;
    if (!el || el.closest('.facedown,dialog')) return;
    const card = cards.find((c) => c.code === el.dataset.card);
    if (card) return { card, el };
    if (el instanceof HTMLImageElement && el.alt)
      return { card: { name: el.alt, code: el.dataset.card || '', imageUrl: el.src }, el };
  }
  const events: React.HTMLAttributes<HTMLElement> = {
    onKeyDownCapture: (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const hit = find(e.target);
      if (hit && hit.el instanceof HTMLImageElement) {
        e.preventDefault();
        e.stopPropagation();
        inspect(hit.card);
      }
    },
    onPointerOverCapture: (e) => {
      if (e.pointerType !== 'mouse' || e.buttons || active) return;
      const hit = find(e.target);
      if (!hit || (e.relatedTarget instanceof Node && hit.el.contains(e.relatedTarget))) return;
      cancel();
      timer.current = window.setTimeout(() => {
        if (!hit.el.isConnected || hit.el.dataset.card !== hit.card.code) return;
        if (pinned && innerWidth > 800) pin(hit.card);
        else show({ card: hit.card, box: hit.el.getBoundingClientRect() });
      }, 250);
    },
    onPointerOutCapture: (e) => {
      if (e.pointerType !== 'mouse') return;
      const next = e.relatedTarget;
      if (next instanceof Element && next.closest('.lens-zoom')) return;
      const current = find(e.target);
      if (current && next instanceof Node && current.el.contains(next)) return;
      clear();
    },
    onPointerDownCapture: (e) => {
      if (e.target instanceof Element && e.target.closest('.lens-zoom')) return;
      clear();
      held.current = false;
      const hit = find(e.target);
      if (!hit || e.pointerType === 'mouse' || !e.isPrimary) return;
      touch.current = { x: e.clientX, y: e.clientY };
      timer.current = window.setTimeout(() => {
        if (hit.el.isConnected && hit.el.dataset.card === hit.card.code) {
          held.current = true;
          inspect(hit.card);
        }
      }, 480);
    },
    onPointerMoveCapture: (e) => {
      const p = touch.current;
      if (p && Math.hypot(p.x - e.clientX, p.y - e.clientY) > 10) cancel();
    },
    onPointerCancelCapture: cancel,
    onPointerUpCapture: cancel,
    onDragStartCapture: clear,
    onContextMenu: (e) => {
      const hit = find(e.target);
      if (hit) {
        e.preventDefault();
        inspect(hit.card);
      }
    },
    onClickCapture: (e) => {
      const hit = find(e.target);
      if (!hit) return;
      clear();
      if (held.current || selecting || hit.el.hasAttribute('data-inspect')) {
        e.preventDefault();
        e.stopPropagation();
        if (!held.current) inspect(hit.card);
        held.current = false;
      }
    },
  };
  const box = peek?.box;
  const width = Math.min(420, innerHeight * 0.62, box ? Math.max(box.left, innerWidth - box.right) - 24 : 0);
  const panel = createPortal(
    <>
      {peek && box && width > 160 && (
        <>
          <div
            aria-hidden
            className="lens lens-hover"
            style={{
              width,
              left: innerWidth - box.right >= width + 12 ? box.right + 10 : box.left - width - 10,
              top: Math.max(
                8,
                Math.min(innerHeight - width * 1.45 - 18, box.top + box.height / 2 - width * 0.72),
              ),
            }}
          >
            <Art card={peek.card} key={peek.card.code} />
          </div>
          <button
            className="lens-zoom"
            aria-label={'Inspect ' + label(peek.card)}
            style={{ left: box.right - 30, top: box.top }}
            onClick={() => inspect(peek.card)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2">
              <circle cx="10" cy="10" r="7" />
              <path d="M15 15l7 7M6 10h8M10 6v8" />
            </svg>
          </button>
        </>
      )}
      {pinned && (
        <aside
          className="lens lens-dock"
          style={left ? { left: 10 } : { right: 10 }}
          aria-label="Pinned card"
        >
          <header>
            <button onClick={() => inspect(pinned)}>Enlarge</button>
            <button onClick={() => flip(!left)}>Move</button>
            <button onClick={() => pin(undefined)}>Unpin</button>
          </header>
          <h2>{label(pinned)}</h2>
          <Art key={pinned.code} card={pinned} />
          {pinned.imageUrl && <Details card={pinned} />}
        </aside>
      )}
      {active && (
        <Viewer
          card={active}
          close={() => open(undefined)}
          pin={() => {
            pin(active);
            open(undefined);
          }}
          add={
            add
              ? () => {
                  add(active.code);
                  open(undefined);
                }
              : undefined
          }
        />
      )}
    </>,
    document.body,
  );
  return { events, panel, active };
}
