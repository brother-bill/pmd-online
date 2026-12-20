# 89. Ideas bank: parked ideas from Discord and the owner

<!-- doc-followups-baseline: 4 -->

_Provenance: started 2026-12-10 (fleet job 9064) at the owner's request, as a living list. An entry records an idea and the owner's response to it; it is **not** a decision to build. A board ticket (frozen or idea) stays on the board, and its entry here only points at it._

Ideas the owner has parked (a pinned Discord post, a playtest aside, a "later" in a design doc) that have no ticket yet, or a note on why one was parked.
To add one: copy an entry's shape, put it at the top of the entries, quote the post and the owner as written, and check the code before writing "How it works today".
When an idea is ticketed, built or rejected, change its status line here; never delete an entry.

## Status key

| Status | Meaning |
|---|---|
| **Parked** | Not ready to build; kept so it can be found later |
| **Ticketed #id** | A ticket exists; the ticket is the source of truth from here |
| **Built** | Shipped; the entry names the PR |
| **Rejected** | The owner said no; the entry keeps the reason |

## Entries (newest first)

### Perish Song on death

- **Date:** 2026-12-07
- **Source:** Discord (channel not recorded), Cultleader Poison [RIM]
- **The idea:** every wild enemy has a tiny chance to cast Perish Song when it faints, and each use of Perish Song in a dungeon raises that chance, so it balances itself. Because the wipe risk would then be real, enemies that know Perish Song could give EXP again. The chance does not reset after a faint and a rescue. Claimed upside: more rescues and more cooperation between players.
- **Owner (Bill, 2026-12-07 10:59):** "maybe for certain dungeons like raid dungeons. perish song should have a 15% accuracy at the moment. could lower the amount of PP it gets to nerf it. will want multiple opinions from people on this."
- **Owner direction (2026-12-10):** it would be a fun mechanic for specific dungeons or special event dungeons.
- **How it works today:**
  - Range and accuracy are Explorers of Sky's: the whole floor, aimed at the singer's foes, with one accuracy-15 roll per foe (`perishsong: { pmdAccuracy: 15 }`, `src/app/shared/lib/pokemon-data/pmd-move-overrides.ts:340`, #2229). PP is 15 (`src/app/shared/lib/pokemon-data/pmd-move-data.generated.ts:285`, generated from the EoS move reference).
  - A hearer counts down from 3 and faints on the third tick (`BALANCE.perishSongTurns`, `src/app/shared/config/balance.config.ts:3116`; the status row is `perishSong` in `src/app/features/dungeon/lib/turn-system/status-engine.ts:522`). The enemy AI scores the move at `BALANCE.aiPerishSongScore` 0.7 (`balance.config.ts:4725`).
  - Bosses resist it by default (`bossBlocked` on the status row). The per-boss opt-out is `BossDef.hearsPerishSong` (`src/app/shared/config/dungeon-registry.ts:98`, read by `bossHearsPerishSong`); no boss sets it yet, and a boss that hears it counts the full 3 (#2489).
  - A wild that faints from the count pays nobody: no EXP, no recruit roll, no Collector drop (`faintOnFloorClock`, `src/app/features/dungeon/lib/turn-system/turn-engine.ts:3063`). Its Aftermath still goes off.
  - Nothing makes a fainting wild use a move. The defeat path (`TurnEngine.defeatEntity`, `turn-engine.ts:8867`) collects a Grudge Trap, awards EXP, sets off Aftermath (`applyAftermath`), rolls a recruit and a Collector drop; Destiny Bond shares damage from `combat-resolver.ts` (`shareDestinyBond`). An on-faint song would be a new hook in that path.
  - The idea's premise that Perish Song enemies give no EXP was not found in the code: only a faint from the count itself pays nothing. Ask the poster what they meant before designing around it.
- **Open questions and risks:**
  - The rising chance is per what: per dungeon run, per floor, or per party? Where is it stored, and does it reach a guest in a party (the host simulates; the chance must replicate)?
  - "Does not reset after a faint and a rescue": the counter has to survive whatever a rescue restores, so it belongs in the run state a rescue carries, not on the floor.
  - A floor-wide song from a wild that just fainted can wipe a team that did nothing wrong; with accuracy 15 per foe that is about one hearer in seven, but a rising chance stacks songs.
  - The owner's own nerf idea (lower PP) changes every Perish Song user, the player's too; a dungeon-scoped rule would not.
  - The owner wants several players' opinions first.
- **Where it could fit:** a raid dungeon or a special event dungeon, as a per-dungeon modifier, not the default for every floor.
- **Status:** Parked. No ticket.

### Home visitor guestbook

- **Date:** recorded in doc 22 §6.2 ("Guestbook: deferred") and again in doc 58 §5 (2026-10-07)
- **Source:** design docs, not Discord: [22-home-building.md](22-home-building.md) and [58-home-3d-walk-and-base-loop.md](58-home-3d-walk-and-base-loop.md) §5
- **The idea:** a visitor leaves one closed-vocabulary phrase from Quick Chat (`story.quickchat.*`, doc 19 §6) on a home they visited, so the owner sees "someone remembered your house".
- **Why it was parked:** doc 22: it is a write from a stranger onto your thing, which is a notification surface and a small abuse surface, so ship visiting first and add it "when the friends list exists and can gate it to friends by default". Doc 58: it needs a peer write into the host's save, which crosses MP-1's line, so it needs a design first.
- **How it works today:** no guestbook exists (no `guestbook` anywhere in `src/`). The friends list the doc waited on does now exist (`src/app/features/multiplayer/services/friends.service.ts`).
- **Open questions and risks:** where the row lives (a `pmd_home_visit` row on api-time, as doc 22 sketched, keeps it out of the host's save); friends only by default; who can delete a line.
- **Where it could fit:** homes and home visits.
- **Status:** Parked. No ticket.

### Raid difficulty for mixed-level parties

- **Date:** owner decision 2026-09-28
- **Source:** the archived options paper doc 18 (`records/archive/design/18-raid-balance.md`), whose row in [README.md](README.md) records the decision
- **The idea:** scale the weekly raid so a party whose members are far apart in level is neither carried nor crushed. Doc 18 measured the level gap and listed knobs.
- **Owner's response (2026-09-28):** "not now, stability first". Doc 18 §4's recommendation had been built (#207) and the owner reverted it (#239); none of its knobs exist.
- **How it works today:** there is no raid level gate (the owner reverted #243's on 2026-09-22, #252: "players attempt raids at any level"). A raid's floors climb `BALANCE.raidLevelSpan` levels and its boss hits with `BALANCE.raidBossDamageScalar` (`src/app/shared/config/balance.config.ts`), the same for every party.
- **Open questions and risks:** any scaling touches the multiplayer determinism guard (`combat-replay.golden.spec.ts`); read doc 18 §1 and §2 before proposing a knob.
- **Where it could fit:** raids.
- **Status:** Parked. No ticket.

## Open items

Every entry above is an idea, not a decision to build. When one is
ticketed, its bullet here takes the ticket id.

- none (idea, not approved: parked, the owner wants several players'
  opinions first) Perish Song on death, as a raid or event dungeon modifier.
- none (idea, not approved: parked in doc 22 §6.2 and doc 58 §5, needs a
  design first) the home visitor guestbook.
- none (idea, not approved: the owner's "not now, stability first",
  2026-09-28) raid difficulty for mixed-level parties.
