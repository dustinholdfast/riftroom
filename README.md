# Riftroom

An unofficial fan-made **Riftbound (League of Legends TCG) online simulator** — a Cloudflare-native clone of play.riftatlas.com/game. Create room-code matches, import decks, and play tabletop-style with manual board controls in the browser.

**Live:** https://riftroom.dustin-eef.workers.dev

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

Riftroom is unofficial. Riftbound and League of Legends are owned by Riot Games; Riot does not endorse or sponsor this project. Card names, text, and artwork © Riot Games, used under Riot's fan-content policy.
