import React, { useEffect, useState } from 'react';
import { audit, csv, totals, type Row } from '../../src/audit';
import './coverage.css';

const limit = 40;
export default function Coverage() {
  const [rows, setRows] = useState<Row[]>([]),
    [failed, fail] = useState(false);
  const [query, search] = useState(''),
    [type, pickType] = useState(''),
    [topic, pickTopic] = useState('');
  const [status, pickStatus] = useState(''),
    [review, pickReview] = useState(''),
    [page, turn] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/cards.json', { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => setRows(audit(data as Parameters<typeof audit>[0])))
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, []);
  if (failed)
    return (
      <p className="wrap">
        Could not load the catalog. <button onClick={() => location.reload()}>Retry</button>
      </p>
    );
  if (!rows.length)
    return (
      <p className="wrap" role="status">
        Reading the card catalog…
      </p>
    );
  const counts = totals(rows);
  const filtered = rows.filter(
    (r) =>
      (!status || r.status === status) &&
      (!type || r.type === type) &&
      (!topic || r.topics.includes(topic)) &&
      (!review ||
        (review === 'Printed costs'
          ? !!r.powerCheck
          : review === 'Flagged'
            ? r.flags.length > 0
            : review === 'Changed'
              ? r.baseline !== r.status
              : r.work === review)) &&
      [r.name, r.code, r.ability, r.engine].join(' ').toLowerCase().includes(query.toLowerCase().trim()),
  );
  const from = page * limit;
  const list = (label: string, items: string[], value: string, set: (v: string) => void) => (
    <label>
      {label}
      <select
        value={value}
        onChange={(e) => {
          set(e.target.value);
          turn(0);
        }}
      >
        <option value="">All</option>
        {items.map((i) => (
          <option key={i}>{i}</option>
        ))}
      </select>
    </label>
  );
  function download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff', csv(filtered)], { type: 'text/csv;charset=utf-8' }));
    a.download = 'riftground-coverage.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <main className="wrap coverage">
      <div className="audit-title">
        <div>
          <small>RIFTGROUND / RULES</small>
          <h1>Card coverage</h1>
        </div>
        <button onClick={download} disabled={!filtered.length}>
          Export {filtered.length.toLocaleString()} rows ↓
        </button>
      </div>
      <p>
        {rows.length.toLocaleString()} catalog entries · Each printing counts once. Select a category to
        filter.
      </p>
      <div className="audit-metrics">
        {counts.map(({ status: key, count, before }) => (
          <button
            key={key}
            data-level={key}
            aria-pressed={status === key}
            onClick={() => {
              pickStatus(status === key ? '' : key);
              turn(0);
            }}
          >
            <span>{key}</span>
            <strong>{count}</strong>
            <small>
              {((count / rows.length) * 100).toFixed(1)}% ·{' '}
              {count === before ? 'unchanged' : (count > before ? '+' : '') + (count - before) + ' entries'}
            </small>
          </button>
        ))}
      </div>
      <details>
        <summary>How to read this audit</summary>
        <p>
          Automated covers the core effect. Partial means some choices, costs or interactions need review.
          Manual means players handle card text at a freeform table. The two unsupported entries are reference
          markers.
        </p>
        <p>
          Changes compare with the previous release (163 automated entries). Outcome tested covers 123
          printings with new checks. Printed costs shows seven domain corrections tested with matching and
          mismatched resources. Both filters include Hush and Raucous Anthem. Topic tags come from card text
          and may overlap. A spell smoke test checks that it runs, without proving every interaction.
        </p>
      </details>
      <div className="audit-tools">
        <label>
          Find a card
          <input
            type="search"
            placeholder="Name, code or ability"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              turn(0);
            }}
          />
        </label>
        {list('Type', [...new Set(rows.map((r) => r.type))].sort(), type, pickType)}
        {list('Topic', [...new Set(rows.flatMap((r) => r.topics))].sort(), topic, pickTopic)}
        {list(
          'Review',
          ['Outcome tested', 'Printed costs', 'Changed', 'Flagged', 'Baseline'],
          review,
          pickReview,
        )}
        <button
          onClick={() => {
            turn(0);
            pickReview('');
            search('');
            pickType('');
            pickTopic('');
            pickStatus('');
          }}
        >
          Reset
        </button>
      </div>
      <div className="audit-title">
        <span role="status">
          {filtered.length
            ? from + 1 + '–' + Math.min(filtered.length, from + limit) + ' of ' + filtered.length
            : 'No matching entries'}
        </span>
        <div className="row">
          <button disabled={!page} onClick={() => turn(page - 1)}>
            Previous
          </button>
          <button disabled={from + limit >= filtered.length} onClick={() => turn(page + 1)}>
            Next
          </button>
        </div>
      </div>
      {filtered.slice(from, from + limit).map((r) => (
        <details className="audit-row" key={r.code}>
          <summary>
            <strong>{r.name}</strong>
            <code>{r.code}</code>
            <span>{r.type}</span>
            <b data-level={r.status}>{r.status}</b>
          </summary>
          <div>
            <p>
              {r.baseline !== r.status ? r.baseline + ' → ' + r.status + ' · ' : ''}
              {r.work} · {r.evidence}
            </p>
            {r.flags.length > 0 && <p className="audit-warning">{r.flags.join(' · ')}</p>}
            {r.status !== 'Manual' && r.ability && <p>{r.ability}</p>}
            <p>{r.note}</p>
            <small>
              {r.topics.join(' / ')} · Engine signals · {r.engine}
            </small>
          </div>
        </details>
      ))}
    </main>
  );
}
