import { roster } from '../../src/worker/lineup';
import type { DeckCard } from './api';
import { useInspection } from './Inspection';
import catalog from '../../data/cards.json';
import React, { useState } from 'react';
import { GameView, type GameState } from './room';
import { BOT_ID, BOT_NAME, botDeckCards, botStep, type BotLevel } from '../../src/worker/bot';
import {
  buildGame,
  takeChampion,
  readyUp,
  playCard,
  moveUnit,
  endTurn,
  passPriority,
  legendAbility,
  decide,
} from '../../src/worker/game';

const cards = catalog.map((c) => ({ ...c, ability: c.ability ?? undefined }));
const id = 'practice';
export function start(deck: BotLevel, level: BotLevel, imported?: DeckCard[]) {
  const game = buildGame(
    [
      { userId: id, name: 'You', deckCards: imported ? roster(JSON.stringify(imported)) : botDeckCards(deck) },
      { userId: BOT_ID, name: BOT_NAME[level], deckCards: botDeckCards(level) },
    ],
    id,
  );
  const champion = imported ? imported.find(c => c.preferred) : game.players[id].mainDeck.find(c => c.name === 'Shen');
  if (!champion) throw Error('Choose a Champion before starting practice.');
  const error = takeChampion(game, id, champion.code) || readyUp(game, id);
  if (error) throw Error(error);
  advance(game, level);
  return game;
}
function advance(game: ReturnType<typeof buildGame>, level: BotLevel) {
  for (let i = 0; i < 64 && botStep(game, level); i++) {}
}
export default function Practice({ imported, back }: { imported?: DeckCard[]; back?: () => void }) {
  const { events, panel } = useInspection(cards);
  const [level, setLevel] = useState<BotLevel>('easy');
  const [deck, setDeck] = useState<BotLevel>('normal');
  const [game, setGame] = useState<ReturnType<typeof buildGame> | null>(null);
  const [error, setError] = useState('');
  function send(action: object) {
    if (!game) return;
    const g = structuredClone(game);
    const m = action as {
      type: string;
      key: string;
      ids: string[];
      iid: string;
      bfIdx?: number;
      targetIid?: string;
      addCostIid?: string;
      discardIid?: string;
      selected?: string[];
      amount?: number;
    };
    let issue: string | null;
    switch (m.type) {
      case 'game_decide':
        issue = decide(g, id, m.key, m.ids || []);
        break;
      case 'game_play':
        issue = playCard(
          g,
          id,
          m.iid,
          m.bfIdx ?? null,
          m.targetIid ?? null,
          m.addCostIid ?? null,
          m.discardIid ?? null,
          m.selected || [],
          m.amount ?? 0,
        );
        break;
      case 'game_move':
        issue = moveUnit(g, id, m.iid, m.bfIdx ?? null);
        break;
      case 'game_end_turn':
        issue = endTurn(g, id);
        break;
      case 'game_pass':
        issue = passPriority(g, id);
        break;
      case 'game_legend_ability':
        issue = legendAbility(g, id, m.targetIid ?? null, m.discardIid ?? null);
        break;
      default:
        return;
    }
    setError(issue || '');
    if (!issue) {
      advance(g, level);
      setGame(g);
    }
  }
  return (
    <main {...events} className={game?"wrap tabletop playing":"wrap tabletop"} style={{ paddingTop: 24 }}>
      {panel}
      <div className="row">
        <h2>Practice against Riftbot</h2>
        {back ? <button onClick={back}>Back to deck</button> : <a href="#/">Home</a>}
      </div>
      {!game ? (
        <section className="card">
          <p>
            {imported ? "Using your Starfoil deck." : "Choose a starter deck."} First player is chosen at random. This match stays in your browser and
            ends when you leave.
          </p>
          <div className="row">
            {!imported && <label>
              Starter deck{' '}
              <select value={deck} onChange={(e) => setDeck(e.target.value as BotLevel)}>
                <option value="normal">Shen · Units</option>
                <option value="hard">Shen · Reactions</option>
              </select>
            </label>}
            <label>
              Opponent{' '}
              <select value={level} onChange={(e) => setLevel(e.target.value as BotLevel)}>
                <option value="easy">Novice</option>
                <option value="normal">Normal</option>
                <option value="hard">Elite</option>
              </select>
            </label>
            <button className="primary" onClick={() => {
              try { setGame(start(deck, level, imported)); }
              catch (e) { setError((e as Error).message); }
            }}>
              Start practice
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </section>
      ) : (
        <>
          <div className="row">
            <button
              onClick={() => {
                setError('');
                setGame(null);
              }}
            >
              End practice
            </button>
            <span role="status">
              {game.status === 'gameover'
                ? 'Practice complete'
                : game.decisions?.length
                  ? 'Choose an option to continue.'
                  : game.chain.length
                    ? 'Respond to the spell or pass priority.'
                    : game.showdown
                      ? 'Pass focus to advance the showdown.'
                      : game.turn === 1
                        ? 'Play an affordable unit at base, then end your turn.'
                        : 'Move ready units to a battlefield to contest it. Reach 8 points to win.'}
            </span>
          </div>
          {error && <p role="alert">{error}</p>}
          <GameView game={game as unknown as GameState} userId={id} send={send} still={false} />
        </>
      )}
    </main>
  );
}
