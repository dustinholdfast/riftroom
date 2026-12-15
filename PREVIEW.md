# Play preview

Run `npm ci`, `npm test` and `npm run preview:isolated` on Node 24. Visit http://localhost:3000. The preview uses local Miniflare storage and a simulated mailbox. Restarting it clears the data. Keep the test server on a private connection. It displays sign-in codes for any @example.test address.

1. Open Practice vs bot while signed out. Choose a starter and opponent. Guest practice ends on leaving the page.
2. In two isolated browser profiles, sign in with one@example.test and two@example.test. Enter each on-screen code. Choose the same queue in each lobby.
3. Select a champion and ready up. Reload the page or return via Resume. Concede or finish, then open My results in the lobby. Quick Play records one public board summary per turn, visible only to the participants.
4. Build or import a deck, then open Rules coverage. Each copy counts once, including runes. Review cards that require manual play. Custom decks belong in regular rooms.

## Release considerations

Quick Play is a mirror matchup using the existing Shen starter. The two queues pair waiting players in arrival order. The preview leaderboard starts at 1,000 points and applies 16 points per ranked win or loss. Practice, private rooms and regular public tables stay outside those statistics. There is no opponent timeout or rating-based pairing yet. A player can reconnect or concede an unfinished game. The replay stores the last board state for each turn and omits hands, chat and action-by-action playback.

Before any future production release, apply the additive tables and indexes in schema.sql to the target D1 database. Use the standard Vite build with the original Worker entry point. The local preview script is test infrastructure only.
