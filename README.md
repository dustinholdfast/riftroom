# Riftground

An unofficial fan-made **Riftbound (League of Legends TCG) online simulator** — a Cloudflare-native clone of play.riftatlas.com/game. Create room-code matches, import decks, and play tabletop-style with manual board controls in the browser.

**Live:** https://riftroom.dustin-eef.workers.dev

The project is now called Riftground. Keep the existing `riftroom` Worker, D1 database, sender address and browser storage keys so current links, accounts and saved preferences continue to work.

## Stack

- **Frontend:** React + Vite SPA, served as Workers static assets
- **Backend:** Cloudflare Worker (plain TypeScript, no framework)
- **Auth:** Cloudflare Email Sending delivers single-use sign-in codes. Configure the MAIL and AUTH_LIMIT bindings and COOKIE_SECRET. The local integration test uses a simulated mailbox. Run it with `node tests/social.mjs`.
- **Realtime:** one Durable Object per room (`RoomDO`), WebSocket with hibernation API, connection tags for identity across eviction
- **Data:** D1 (`riftroom-db`) for users, auth codes, sessions, decks, room registry
- **Card data:** 1,407 cards from [LouisCourrian/riftbound-cards](https://github.com/LouisCourrian/riftbound-cards) (Riot fan-policy compliant), trimmed to `web/public/cards.json`; card art hotlinks Riot's official CDN

## Game features (MVP)

- Six-character room codes, live presence, chat + action log
- Per-player zones: deck / hand / battlefield / trash / resources / legend
- Draw (1/5), shuffle, mulligan, create tokens, flip face-down, d6 rolls, board reset
- Deck import: paste "4 Card Name" lines, matched against the card database, saved per account
- Server-authoritative state; every action broadcasts a snapshot to all sockets

## Development

```bash
npm install
npm run dev:web     # Vite dev server (proxies /api to :8787)
npx wrangler dev    # local Worker + DO
npm run deploy      # build web + wrangler deploy
npx wrangler d1 execute riftroom-db --remote --file schema.sql
```

## Legal

Riftground is unofficial. Riftbound and League of Legends are owned by Riot Games; Riot does not endorse or sponsor this project. Card names, text, and artwork © Riot Games, used under Riot's fan-content policy.

### Starfoil deck import

Use `#starfoil` to review a shared Riftbound link or start a game from a private deck in Starfoil Deckbuilder. Private transfers arrive in a URL fragment, are redeemed once via POST, and stay in memory during review. Refreshing requires a fresh transfer. Practice is local. Saving creates a separate copy under the signed-in Riftground account. A printing is substituted only when its full name resolves to one entry, with a visible warning. Missing or ambiguous cards block saving and play.

Deploy Deckbuilder migration 0017 and its named RiftRoom entrypoint before enabling the STARFOIL service binding. Keep staging bound to a separate staging Worker and database. No shared cookies or account linking are required. The existing clipboard importer remains available if the binding is unavailable.
