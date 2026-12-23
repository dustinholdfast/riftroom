import { roster } from '../../src/worker/lineup';
import type { DeckCard } from './api';
import { useInspection } from './Inspection';
import catalog from '../../data/cards.json';
import React, { useState } from 'react';
import { GameView, type GameState } from './room';
import { BOT_ID, BOT_NAME, botDeckCards, botStep, type BotLevel } from '../../src/worker/bot';
import {
  activateDrive,
  equip,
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
      {
        userId: id,
        name: 'You',
        deckCards: imported ? roster(JSON.stringify(imported)) : botDeckCards(deck),
      },
      { userId: BOT_ID, name: BOT_NAME[level], deckCards: botDeckCards(level) },
    ],
    id,
  );
  const champion = imported
    ? imported.find((c) => c.preferred)
    : game.players[id].mainDeck.find((c) => c.name === 'Shen');
  if (!champion) throw Error('Choose a Champion before starting practice.');
  const error = takeChampion(game, id, champion.code) || readyUp(game, id);
  if (error) throw Error(error);
  advance(game, level);
  return game;
}
// Reproducible board for the isolated preview. No changes to normal starter hands.
function equipmentDemo(level: BotLevel, weapon = false) {
  const game = start('normal', level);
  const me = game.players[id];
  const pieces = buildGame([
    {
      userId: id,
      name: me.name,
      deckCards: roster(
        JSON.stringify(
          [
            'ogn-052-298',
            'ogn-051-298',
            'ven-027-166',
            'unl-158-219',
            'sfd-099-221',
            'sfd-064-221',
            'rad-150-167',
          ].map((code) => ({ code, count: 1 })),
        ),
      ),
    },
  ]).players[id].mainDeck;
  const find = (code: string) => pieces.find((c) => c.code === code)!;
  const field = game.battlefields[0];
  const demoField = cards.find((c) => c.code === 'rad-157-167')!;
  Object.assign(field, { code: demoField.code, name: demoField.name, imageUrl: demoField.imageUrl });
  field.units.push(find('ogn-052-298'));
  field.controllerId = id;
  me.base.push(find('ogn-051-298'), find('ven-027-166'), find('unl-158-219'));
  if (weapon) {
    me.hand = [find('sfd-099-221'), find('sfd-064-221')];
    const blade = find('rad-150-167'),
      host = field.units[0];
    me.base.push(blade);
    const err = equip(game, id, blade.iid, host.iid, [me.base[0].iid]);
    if (err) throw Error(err);
    for (const who of [...game.awaiting]) passPriority(game, who);
  }
  me.xp = 1;
  me.runesBoard.push({
    iid: crypto.randomUUID(),
    domain: 'Calm',
    code: 'ogn-042-298',
    name: 'Calm Rune',
    exhausted: false,
  });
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
      case 'game_drive':
        issue = activateDrive(g, id, m.iid);
        break;
      case 'game_equip':
        issue = equip(g, id, m.iid, m.targetIid || '', m.selected);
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
    <main
      {...events}
      className={game ? 'wrap tabletop playing' : 'wrap tabletop'}
      style={{ paddingTop: 24 }}
    >
      {panel}
      <div className="row">
        <h2>Practice against Riftbot</h2>
        {back ? <button onClick={back}>Back to deck</button> : <a href="#/">Home</a>}
      </div>
      {!game ? (
        <section className="card">
          <p>
            {imported ? 'Using your Starfoil deck.' : 'Choose a starter deck.'} First player is chosen at
            random. This match stays in your browser and ends when you leave.
          </p>
          <div className="row">
            {!imported && (
              <label>
                Starter deck{' '}
                <select value={deck} onChange={(e) => setDeck(e.target.value as BotLevel)}>
                  <option value="normal">Shen · Units</option>
                  <option value="hard">Shen · Reactions</option>
                </select>
              </label>
            )}
            <label>
              Opponent{' '}
              <select value={level} onChange={(e) => setLevel(e.target.value as BotLevel)}>
                <option value="easy">Novice</option>
                <option value="normal">Normal</option>
                <option value="hard">Elite</option>
              </select>
            </label>
            <button
              className="primary"
              onClick={() => {
                try {
                  setGame(start(deck, level, imported));
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Start practice
            </button>
            {import.meta.env.MODE === 'sandbox' && !imported && (
              <>
                <button onClick={() => setGame(equipmentDemo(level))}>Try Equipment</button>
                <button onClick={() => setGame(equipmentDemo(level, true))}>Try Weaponmaster</button>
              </>
            )}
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
                    ? 'Respond or pass priority to resolve the effect.'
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
