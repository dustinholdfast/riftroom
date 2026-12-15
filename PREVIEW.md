# Gameplay preview and audit

The baseline was main at d935c3e. All account and multiplayer tests use local Miniflare with a simulated mailbox and temporary D1 and Durable Object storage. No production sessions are needed.

## Try the preview

Use Node 24 and run `npm ci`, `npm test` and `npm run preview:isolated`. Open http://localhost:3000. Keep this server private because the preview displays sign-in codes on screen. Restarting it clears the test data.

1. Open Practice vs bot. Select either starter, pick a difficulty, then start. Try the Fields, Base and Hand shortcuts. Select a card to review its cost, effect and legal timing. Guest practice ends when you leave.
2. In separate browser profiles, sign in with one@example.test and two@example.test. Use the codes shown in each profile. Choose the same queue. The two players can pick different decks.
3. Select champions and ready up. Use an open field, start a showdown, then compare the attack and defense totals with the combat log after passing focus. Responses can change those totals.
4. Reload one session. Check that the other player sees the reconnect countdown and that the match resumes. After finishing a match, open My results to see the turn summaries.
5. Save a custom deck and choose it under Match deck. Ranked checks the saved list on the server. A casual list still needs a legend, matching champion and at least five main cards.

## Audit findings

| Area | Finding | Preview change |
| --- | --- | --- |
| Board state | Printed Might and some target limits ignored temporary values, bonuses and tokens. | Gameplay, targeting and combat summaries use shared Might calculations. Stunned units contribute zero combat damage. |
| Card choices | Small inline menus presented options at the wrong time. Champion actions were limited to the main turn. | The card panel shows costs, support and destinations. Response windows also apply to champions. The Worker validates final choices. |
| Navigation | Long tables separated the hand from the active battlefield on narrow screens. | The turn strip links to fields, base and hand. Larger cards scroll horizontally on small screens. Selected targets receive focus. |
| Bot decisions | Elite compared one attacker to defenders without accounting for the full board. | Contested fights use the same unit, duel and aura calculations as combat. Movement excludes gear. |
| Quick Play | Every pairing used the same starter. | Two starters and saved lists are available. D1 stores the queued card codes and counts so subsequent deck edits cannot change a matched roster. |
| Abandoned matches | A player could remain in an unfinished pairing indefinitely when an opponent left. | A server alarm allows 90 seconds to reconnect and three minutes for an uninterrupted turn or response window. Once one player is ready, the other has three minutes to finish setup. Setup timeouts cancel without a result. During play, a timeout forfeits. Both players offline pauses enforcement. |

## Scope and release checks

- The existing catalog classifies 118 entries as automated, 401 partial, 886 manual and two unsupported. These counts describe individual entries. They do not measure complete match accuracy. Custom ranked lists use the existing Standard snapshot and reject unsupported entries. Partial and manual effects can still affect play. Review these before a competitive launch.
- The queue uses arrival order. The leaderboard starts at 1,000 and applies 16 points for a ranked win or loss. Elo pairing, seasons and comprehensive rules automation remain future work.
- The automated suite covers the hand markup, targeting, combat, bot setup, queue ownership, deck snapshots, private turn summaries, simulated timeout and reconnection. A DOM component check also exercised the card dialog and action dispatch. Real-device visual checks, full-length competitive play and load tests remain outstanding.
- Before any future deployment, apply the additive match_decks table in schema.sql to the target database. Existing matches without snapshots use the original starter. Use the standard production build. The test server and simulated mailbox belong only in isolated previews.
