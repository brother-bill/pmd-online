# 04 — Team Rank

Team rank is the mission-driven progression track (separate from Pokémon
levels). It rises by completing **rescue missions** (bulletin board + player
rescues, doc 05) and story quests; dungeon first-clears grant a small amount
too so pure story players still rank up slowly.

## Tiers

PMD-canon ladder, 10 tiers. Points are cumulative rank points (RP).

| Tier | Name | RP needed | Bag slots | Storage cap | Recruit bonus | Tier reward |
|---|---|---|---|---|---|---|
| 1 | Normal | 0 | 16 | 64 | +0% | — |
| 2 | Bronze | 100 | 20 | 96 | +0.5% | Bronze badge + 500 Poké + 2 Reviver Seeds |
| 3 | Silver | 300 | 24 | 128 | +1% | Silver badge + 1,000 Poké + Power Band |
| 4 | Gold | 800 | 28 | 192 | +1.5% | Gold badge + 2,000 Poké + Friend Bow¹ |
| 5 | Diamond | 2,000 | 32 | 256 | +2% | Diamond badge + 4,000 Poké + rare orb bundle |
| 6 | Super | 4,000 | 36 | 320 | +2.5% | Super badge + 6,000 Poké |
| 7 | Ultra | 7,500 | 40 | 384 | +3% | Ultra badge + 10,000 Poké + rare held item |
| 8 | Hyper | 12,000 | 44 | 448 | +4% | Hyper badge + 15,000 Poké |
| 9 | Master | 20,000 | 48 | 512 | +5% | Master badge + 25,000 Poké |
| 10 | Guildmaster | 35,000 | 56 | 999 | +5% | Guildmaster badge + cosmetic team flair (MP-visible) |

¹ Friend Bow (+10% recruit) intentionally arrives at Gold, when revisit-
recruiting bosses becomes a core loop.

All numbers live in `shared/config/rank.config.ts` — tuning must be data-only.
The recruit bonus column is the `rankRecruitBonus` referenced in doc 03.

## RP awards (baseline)

| Source | RP |
|---|---|
| Bulletin mission | reward table by difficulty: 10/25/50/90/150 (board-gen `REWARD_TABLE`, carried on the mission payload — superlinear so hard missions stay worth it) |
| Player-rescue job | 30 (they're the marquee co-op act) |
| Story quest | quest-defined (20–150) |
| Dungeon first clear | 5 + floor DL ÷ 10, plus a DL-scaled first-clear item (`firstClearItem`) |

## Badges

Badge per tier shown on the team card / HUD / multiplayer presence. Asset
plan: reuse the PMD rank badge sprites from the CDN if present (asset audit,
doc 06 §5) else commission a 10-icon set; UI renders them from
`rank.config.ts` metadata either way.

## Rank-up moment

Rank-ups are evaluated when RP is awarded **in the hub** (mission turn-in,
doc 05) — never mid-dungeon — so the celebratory dialog + badge + bag
expansion all happen in one place and bag size can't change during a run.

## Definition of done (M6, rank part)

- [ ] `rank.config.ts` + pure `rank-engine.ts` (RP → tier, next-tier progress)
- [ ] RP awards wired to mission turn-in, story quests, first clears
- [ ] Bag/storage caps read from rank everywhere (inventory store, storage UI, shop buy checks)
- [ ] Rank-up ceremony dialog + badge display on team card and HUD
- [ ] Persistence: RP in profile doc (RxDB) + snapshot sync (doc 09)
- [ ] Unit tests: tier thresholds, RP award table, cap lookups
