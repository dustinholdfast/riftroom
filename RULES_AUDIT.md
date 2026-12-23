# Riftground rules audit · Phase 4

The preview classifies **268 of 1,407 printings (19.0%)** as automated, up from 163 (11.6%) at e61e672. Alternate printings count separately. Automated covers the core effect. Interactions with other cards can still require review.

| Type | Automated | Partial | Manual | Unsupported |
| --- | ---: | ---: | ---: | ---: |
| Unit | 106 | 140 | 496 | 0 |
| Spell | 81 | 190 | 0 | 0 |
| Legend | 25 | 23 | 97 | 0 |
| Gear | 14 | 56 | 70 | 0 |
| Battlefield | 12 | 5 | 60 | 0 |
| Rune | 30 | 0 | 0 | 0 |
| Token | 0 | 0 | 0 | 2 |
| **Preview** | **268** | **414** | **723** | **2** |
| Previous release | 163 | 367 | 875 | 2 |

## What changed

- The new effect checks cover 123 printings across 96 distinct card names. Of these, 74 moved from Manual to Automated and 31 from Partial to Automated. This includes previously working effects verified by new assertions.
- Fifteen moved from Manual to Partial and three remained Partial. These cases need work on simultaneous deaths, Might outside combat, secondary play and token effects, or carrying over unused Energy.
- The server and hand hints share a payment planner. It uses ready runes for Energy first, then eligible sources for any shortfall. For Power, it prefers matching gear, then ready Gold, then matching runes. The planner checks the full cost before spending resources. Payment selection is automatic.
- Combat previews, hard bot projections and combat resolution share calculations for conditional Might. Ordinary movement between battlefields requires Ganking or a battlefield exception.
- Manual entries require freeform play for the card text. Buff and XP Tracker are reference markers.

## Verified Power costs

The linked publisher images show the printed symbols. Both catalog copies now include all seven domains. Each card has a matching payment test and a mismatched payment test that checks the game stays unchanged.

| Source image | Printing | Power |
| --- | --- | --- |
| [Scorched Earth](https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/e646f9850571e20eca22e07af5d4dd68813fdd19-744x1039.png) | rad-006-167 | 1 Fury |
| [Antagonistic Apparatus](https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/5be775464c8b897501317c6d32fd60c8b962b5c2-744x1039.png) | rad-009-167 | 1 Fury |
| [Whirling Twirligig](https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/a05ff95e5bb933664e09656973c72f4d39d8e701-744x1039.png) | rad-022-167 | 1 Fury |
| [Hush](https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/b9c1b9441e42639805b715466938ccd26b89892d-744x1039.png) | rad-041-167 | 2 Calm |
| [Pitiless Stalker](https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/fc61b244fb3ed01d61617c3c2633a71424604130-744x1039.png) | rad-104-167 | 1 Chaos |
| [Protector's Shield](https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/97618bc30e9b65a2e5223e6f94db58d7098d30a6-744x1039.png) | rad-123-167 | 1 Order |
| [Raucous Anthem](https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/0c307d5f4785efc4f0a4c8e486b53735f8cf04aa-744x1039.png) | rad-134-167 | 1 Order |

## Reproduce the audit

Open **Explore card coverage** or visit `#coverage`. The **Changed** filter shows 120 changes in support level. **Outcome tested** shows the 123 printings reviewed for effects. **Printed costs** shows the seven payment corrections. Hush and Raucous Anthem appear in both test groups. Expand rows for evidence and remaining limitations. The CSV export follows the current filters.

Run `npm run audit:cards` for the full coverage.csv and `npm test` for the suite. The new 149 scenarios include the 123 effect checks, 14 printed payment checks and 12 additional boundary cases. The suite retains the previous 49 focused checks and 271 spell smoke checks. A successful spell cast alone does not establish rules accuracy. Topic tags come from text matches and can overlap.

The counts describe engine coverage. Comprehensive official rules validation remains outstanding. The next priority is consistency between combat and noncombat Might, followed by simultaneous death and token sequencing.


### Equipment

All 43 Gear printings with Equip are classified as Partial. Tests cover paying Equip, attachment, printed Might, movement and leaving play. The Equip action uses the chain and targets a controlled unit in either base or battlefield. Attached Equipment cannot activate its own Equip again while its printed rules text is inactive. Quick-Draw and Weaponmaster give both players priority before attachment. Weaponmaster supports all 18 unit printings and the two Sand Soldier legend printings. It can transfer attached Gear. Under 821.1.c.3 the discount removes an explicit [A]. Domain costs [C], Energy and nonstandard costs still apply.

The preview automates common Equipment effects in combat, movement, scoring and removal. Review individual notes in the catalog. Copy effects, face-down play, ability Deflect costs and some interactions with other cards still need manual handling. Last Rites and The Zero Drive play units at base. The simulator resolves many simultaneous triggers in board order. See Core Rules 716, 725, 818, 819 and 821.
