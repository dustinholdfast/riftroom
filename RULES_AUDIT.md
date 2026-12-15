# RiftRoom rules audit

Across 1,407 printings representing 1,103 distinct names, the engine now classifies 163 as automated (11.6%), up from 118 (8.4%) at f19957d. The audit counts each printing once, including alternate art. Automated means the core effect runs in the engine. Interactions with other cards can still require review.

## What changed

- 29 printings already resolved correctly in focused tests and moved from Partial to Automated.
- 20 printings exposed errors. Fixes moved 16 to Automated and one to Partial. Two stayed Partial and one stayed Automated.
- Winning a hold now ends the turn before further channeling or drawing. Supernova now draws two after damage. Iterative Design produces one Mech.
- Three corrected cards still need work. Iterative Design needs Flow handling from trash, Clairvoyance needs Predict ordering, and Unsung Hero needs contextual Might checks.

| Type | Automated | Partial | Manual | Unsupported |
| --- | ---: | ---: | ---: | ---: |
| Unit | 54 | 131 | 557 | 0 |
| Spell | 74 | 197 | 0 | 0 |
| Legend | 2 | 21 | 122 | 0 |
| Gear | 0 | 14 | 126 | 0 |
| Battlefield | 3 | 4 | 70 | 0 |
| Rune | 30 | 0 | 0 | 0 |
| Token | 0 | 0 | 0 | 2 |
| **Preview** | **163** | **367** | **875** | **2** |
| Previous release | 118 | 401 | 886 | 2 |

Partial means the engine handles some aspects and players may need to resolve others. Manual entries require freeform play for the card text. Buff and XP Tracker are reference markers.

## How to verify

Open **Explore card coverage** from the home page or visit `#coverage`. Filter by type, topic, support level or review result. Expand a row for notes and export the filtered CSV. The Changed filter shows 46 entries with a new support level. Fixed includes corrections that retained the same level.

Run `npm run audit:cards` for the full coverage.csv and `npm test` for the suite. The audit compares the web catalog with Worker definitions and support classifications for every code. The 271 spell smoke checks exercise casting and resolution. The 49 focused cases check specific outcomes such as hand size, token count, scoring and choices. Entries outside that set retain their earlier classifications. This audit uses the project catalog and tests. Full official rules conformance remains unverified.

## Recommended next milestones

1. Verify seven Power costs against source data before widening ranked support. The catalog lacks domain information for Scorched Earth (rad-006), Antagonistic Apparatus (rad-009), Whirling Twirligig (rad-022), Hush (rad-041), Pitiless Stalker (rad-104), Protector's Shield (rad-123) and Raucous Anthem (rad-134). Confirm whether each cost is unrestricted or needs a domain, then test payment.
2. Reach 100 focused outcomes and at least 200 automated printings. Start with combat modifiers, payment and death triggers. Among Partial and Manual entries, text mentions combat on 374 printings, resources on 283 and removal or recovery on 261. These overlapping keyword counts guide prioritization. Each candidate needs a specific test before promotion.
3. Keep all 271 spell smoke checks and the multiplayer, reconnect, scoring and bot suites passing. Add negative cases for optional choices, unmet costs and timing windows before expanding ranked eligibility.
