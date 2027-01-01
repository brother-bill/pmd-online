# 04 — Team Rank

_Provenance: **written by the owner** (2026-07-05, `ade57a0`). Automated jobs have since edited it in place as each part shipped._

Team rank is the mission-driven progression track (separate from Pokémon
levels). It rises by completing **rescue missions** (bulletin board + player
rescues, doc 05) and story quests; dungeon first-clears grant a small amount
too so pure story players still rank up slowly.

## Tiers

PMD-canon ladder, 10 tiers. Points are cumulative rank points (RP).

| Tier | Name | RP needed | Bag slots | Storage cap² | Recruit bonus | Tier reward |
|---|---|---|---|---|---|---|
| 1 | Normal | 0 | 28 | 200 | +0% | — |
| 2 | Bronze | 100 | 32 | 250 | +0.5% | Bronze badge + 500 Poké + 2 Reviver Seeds |
| 3 | Silver | 300 | 36 | 300 | +1% | Silver badge + 1,000 Poké + Power Band |
| 4 | Gold | 800 | 40 | 350 | +1.5% | Gold badge + 2,000 Poké + a quest that pays a Friend Bow¹ |
| 5 | Diamond | 2,000 | 42 | 400 | +2% | Diamond badge + 4,000 Poké + rare orb bundle |
| 6 | Super | 4,000 | 44 | 500 | +2.5% | Super badge + 6,000 Poké |
| 7 | Ultra | 7,500 | 46 | 600 | +3% | Ultra badge + 10,000 Poké + rare held item |
| 8 | Hyper | 12,000 | 48 | 700 | +4% | Hyper badge + 15,000 Poké |
| 9 | Master | 20,000 | 52 | 850 | +5% | Master badge + 25,000 Poké |
| 10 | Guildmaster | 35,000 | 56 | 1,000 | +5% | Guildmaster badge + cosmetic team flair (MP-visible) |

¹ Friend Bow (+10% recruit) intentionally arrives at Gold, when revisit-
recruiting bosses becomes a core loop. Until 2026-12-23 the tier gave the bow
outright; now the first climb to Gold opens `skitty-first-day`, and that quest
pays it (see "Gold's quest" below). Every other source of the bow is unchanged.

² Kangaskhan's limit in spaces, a stack of up to 99 counting as one, the
way the bag counts slots (doc 57 §2, 2026-12-27). Until 2026-12-06 it was
counted per copy (80 to 999), from then until 2026-12-09 it ran 48 to 256,
and from then until 2026-12-27 64 to 320.

The ladder lives in `shared/config/rank.config.ts` (`RANK_TIER_ROWS`) —
tuning must be data-only — EXCEPT the RP column, which is the server's:
`RANK_TIER_RP` in `@singularity/pmd-contracts`
(`libs/pmd-shared/pmd-contracts/src/register.ts`, the thresholds api-time attests
ranks with). `RANK_TIERS` fills each row's `rpNeeded` from it, so the client
never types a threshold. The Trade Post stall slots are the contracts' too
(`stallSlotsForTier()` over `MARKET_CONFIG.stallSlotsByTier`,
`libs/pmd-shared/pmd-contracts/src/market.ts`): 3 / 4 / 5 / 6 / 7 / 8 / 8 / 9 / 9 / 10
from Normal to Guildmaster. (Corrected 2026-10-12: this line said all numbers
live in `rank.config.ts`. Line numbers dropped 2026-12-03: they had moved.)
The recruit bonus column is the `rankRecruitBonus` referenced in doc 03.

## RP awards (baseline)

| Source | RP |
|---|---|
| Bulletin mission | rolled per notice by `rollBoardReward` (`libs/pmd-shared/pmd-contracts/src/board-rewards.ts`) and carried on the mission payload: a base by difficulty of 10/25/50/90/150 (superlinear so hard missions stay worth it), times 1 + 0.12 per floor below B1F, times a seeded jitter of −15% to +25%, rounded, at least 1. A 5★ job on B5F pays 189–278. api-time re-rolls the board to check a claim. (Corrected 2026-12-03: this row gave the bases as flat awards from a `REWARD_TABLE` that no longer exists.) |
| Player-rescue job | 30 (they're the marquee co-op act; `RP_AWARDS.playerRescue`, which `RESCUE_REWARD_RP` reads) |
| Kecleon theft | **minus** 2 per 100 Poké stolen (the product rounded up), at most 60, docked when the run ends with the goods (`shopTheftRpPenalty`). RP can go down. |
| Story quest | quest-defined (20–150) |
| Dungeon first clear | 5 + floor DL ÷ 10, plus a DL-scaled first-clear item (`firstClearItem`) |

## Badges

Badge per tier shown on the team card / HUD / multiplayer presence. Asset
plan: reuse the PMD rank badge sprites from the CDN if present (asset audit,
doc 06 §5) else commission a 10-icon set; UI renders them from
`rank.config.ts` metadata either way.

**The audit ran on 2026-09-21 and the fork resolved to COMMISSION.** There is
no rank badge art on `assets.tahatime.com`: all five manifested categories
were read key by key — `icon/` 109, `objects/` 93, `bg/` 25, `beam/` 15,
`particle/` 665 — and none is a rank, badge, medal, emblem, crest, crown,
trophy or insignia; the one match, `objects/Trap_Seal.None`, is the
move-sealing trap. `item/` and `ui/` have no manifest to read (R2 does not
enumerate), so plausible names were probed by HEAD and all 404. The dumps
this CDN is cut from (PMDODump `RawAsset/Icon`, `RawAsset/Object`) do not
carry Explorers' rank badges. That one-off audit script was retired on
2026-11-25, once every tier had commissioned art; `pnpm run audit:items`
HEAD-checks the images `rank.config.ts` names.

So the metadata half shipped first, and the art followed: six badges on
2026-10-04 and the other four on 2026-11-18. `RankTier.badge` is now
`{ glyph, image }`, every tier names an `item/` image, and **every** surface
draws it through one component (`<app-rank-badge>`): hub menu, guild
register, party sidebar, party dialog, home-visit directory, chat log,
rank-up ceremony. A badge standing alone is a `role="img"` named for its tier
("Bronze Rank"); beside text that already names the tier it is decorative.
Commissioning the set is a data change to `RANK_TIERS[].badge` and nothing
else — `rank-badge.spec.ts` holds the new keys against the shipped `icon/`
manifest the moment they appear.

Open for the owner: 10 icons or 6. The ladder is ten tiers (Normal →
Guildmaster) and the spec covers all ten; Explorers of Sky's own badge art
stops earlier, so a 6-icon set would need a rule for the top four.

## The Register's rank line

The Team & Guild Register shows the total rank points beside the total the next
rank needs ("· 5750 RP · 7500 RP for Ultra"). At Guildmaster there is no next
rank, so it shows the total alone ("· 41250 RP"): points are still added there
(owner, 2026-12-29). Pictures: `docs/reference/register-rank-total/`.

## Rank-up moment

Rank-ups are evaluated when RP is awarded **in the hub** (mission turn-in,
doc 05) — never mid-dungeon — so the celebratory dialog + badge + bag
expansion all happen in one place and bag size can't change during a run.

## Gold's quest (owner, 2026-12-23)

`RankTier.opensQuest` names the quest a tier opens. The first climb to the tier
writes the profile flag `rank-quest:<quest id>` in the same commit as the tier's
money (`rankUpsFor`), and the quest waits on that flag (`requires.flag`), not on
the rank. Each player gets one bow:

- **Reaches Gold now:** 2,000 Poké and the quest. A tier climbed back into
  after a theft opens nothing again.
- **Reached Gold before:** no flag, so no quest. They were given the bow.
- **Old gift not delivered yet** (`OLD_GOLD_GIFT`, a grant ledger row): it is
  delivered as before when the bag or storage has room. With no room it becomes
  the quest, which is part of the save, so the bow can be earned on any device.
  The ledger row is not part of the save.
- **Another copy of the save is loaded:** a leftover row is dropped when that
  save has the quest, and waits when that save has not reached Gold. A
  reward the loaded copy never had, a story quest's item among them, can be
  earned again (doc 09 §2, "A reward the save never had").

`friend-bow-quest.spec.ts` plays each of these.

## Definition of done (M6, rank part)

_Checked 2026-09-21 (docs passthrough): every box below shipped in M0–M9 and had been sitting unticked ever since — STATUS.md has claimed "M0–M9 fully implemented" since 2026-07-05. Exceptions are called out inline._

- [x] `rank.config.ts` + pure `rank-engine.ts` (RP → tier, next-tier progress)
- [x] RP awards wired to mission turn-in, story quests, first clears
- [x] Bag/storage caps read from rank everywhere (inventory store, storage UI, shop buy checks)
- [x] Rank-up ceremony dialog + badge display on team card and HUD
      (2026-09-21: one definition, seven surfaces, tier announced by name —
      emoji until the commissioned art lands, see §Badges)
- [x] Persistence: RP in profile doc (RxDB) + snapshot sync (doc 09)
- [x] Unit tests: tier thresholds, RP award table, cap lookups

## Open items

- none (nothing left undone: every Definition of done box shipped, and all
  ten tier badges have commissioned art since 2026-11-18, which settles the
  "10 icons or 6" question under §Badges)
