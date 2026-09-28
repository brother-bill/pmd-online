# Shareable rescue codes — 2026-09-21

Doc 16 tier 3's "shareable seed-driven code concept", built as our own
format rather than an imitation of Explorers of Sky's (theirs is not
decodable from the material we have, and its fields are gen-4-dex-locked).

A rescue code is **a dungeon, not a message**. Twenty glyphs say
`(dungeon, floor, seed, who fell)`; whoever types them in regenerates the
identical floor from the identical seed and walks in. No account, no
server, no second player online at the same moment.

## The prerequisite, and how it is held

Doc 16's netcode line was the gate: codes need "a pure `(seed, dungeon_id,
floor)` generator with versioned RNG". Both halves now exist and are
tested together.

- `shared/lib/dungeon/dungeon-generator/generator-version.ts` —
  `GENERATOR_VERSION`, currently **2**, embedded in every code. It went to
  2 when #220 (Secret Bazaar / sealed chambers) merged: the Key and the
  eight deposit boxes joined `FLOOR_LOOT_POOL`, the pool grew, and floor
  item draws remapped. The tripwire below caught it on the merge — which is
  the system working, not a problem with it.
- `src/testing/floor-fingerprint.ts` — a floor's whole identity in one
  record: terrain checksum, walkable/secondary counts, spawn and stairs,
  every item with its count, every trap with its identity, the Monster
  House and shop tiles, the generator's monster-spawn tiles, and the next
  32 draws of the floor's gameplay stream (what the enemy roster rolls on).
  It mirrors `DungeonScene.buildDungeon`'s ORDER deliberately, because the
  order is part of what is being pinned.
- `floor-purity.spec.ts` — three fixed floors across the DL range, asserted
  (a) identical twice in a row, (b) identical after the client has done
  other things first — other floors generated, the rng stream burnt, a
  different dungeon's props in the last call — and (c) **pinned to literal
  hashes**. Floors cannot move without that spec going red and telling you
  to bump `GENERATOR_VERSION` in the same commit. That is what makes "an
  old code refuses cleanly" a fact rather than an intention.

## The format

100 bits, big-endian, 20 symbols of 5 bits in four groups of five.

| bits | field | |
| --- | --- | --- |
| 4 | format | this file's version |
| 8 | generator | `GENERATOR_VERSION` that minted it |
| 3 | kind | SOS / A-OK / thank-you / mission |
| 8 | dungeon | registry index, 1..104 |
| 8 | floor | 1..255 |
| 32 | seed | the run seed |
| 11 | species | national dex, 0 = unstated |
| 10 | reserved | must be zero — room to grow at a fixed length |
| 16 | checksum | CRC-16/CCITT over the 84 payload bits |

Alphabet: 32 glyphs with **no `O`, `0`, `I` or `1`** — the four that get
read wrong off a screenshot or someone's handwriting. Case and separators
are stripped on read, so a pasted `h7k2m-9tbvx…` works. Symbols are
whitened by a fixed per-position offset so two rescues from adjacent seeds
do not look like the same code at a glance.

`rescue-code.spec.ts` asserts the checksum's promise exhaustively: **every**
single-symbol typo (20 × 31) and every neighbour swap is caught, and random
20-glyph strings are accepted at roughly the checksum's own odds.

## The offline loop

1. **The collapse.** `maybePostRescue` now runs signed OUT too — an account
   is a way to be rescued, not the only one. Signed in it posts to the
   board as before; signed out (or online and the post failed) it freezes
   the run with `rescueCode` set, `rescueJobId` null, and shows the code.
2. **Taking it on.** The code is typed into the rescue-code dialog and
   accepted as an ordinary mission whose **id IS the code**
   (`player-rescue-code-<CODE>`). That is the trick that needs no new save
   column: `HubWorldScene.claimedRescueSeed` re-derives the run seed from
   the mission id with no network call at all.
3. **The rescue.** Same marker, same mission runtime, same payout path as a
   board rescue — RP and the rescuer's reward item settle through the
   bulletin board's normal claim.
4. **The all-clear.** Reaching the marker mints an A-OK code into a
   localStorage outbox (mid-floor is the worst moment to ask anyone to copy
   twenty letters) and the log says where to find it.
5. **Home.** The fallen player types the A-OK code in; the frozen run goes
   back to `active`, loot and belly and floor exactly as they were left,
   and the hub's expedition board offers Continue.

Entry point: bulletin board → **Rescues** tab → *Rescue codes*, which is
present **signed out**, because signed out is exactly when it is the only
rescue there is.

## Accessibility

The dialog serves all three input worlds. Keyboard and touch use the text
field (which is also where a paste lands). A gamepad cannot type, so the
glyph pad below it is an `@angular/aria` grid — four rows of eight, d-pad
navigable in two dimensions, wrapping both ways. **Back / Clear / Use /
Done live inside that grid**: `DialogService` hands the arrow keys to
anything with `role="grid"` and stops walking its own roving order there,
so a pad player who entered the grid could not leave it if the actions sat
outside.

## Drive-by fix

`DungeonStateManager.trapIdentityAt` folded its hash with `h ^= h >>> 13`,
which is a **signed** int32. Half of all trap tiles indexed the pool
negatively, so `trapPool[-n]` was `undefined`: a trap tile with no
identity, which is never always-visible, draws nothing and springs nothing.
The floor fingerprint found it in its first run. Fixed in the same commit
as the pins, so no code in the wild is invalidated.

## Questions for the owner

Each of these was decided by taking canon EoS behaviour or the design
doc's recommendation as the default. Say the word and any of them moves.

1. **The thank-you item is board-only.** A code SOS does not offer one and
   does not set one aside. The item is held server-side against the job row
   (`rescueRewardItem`), so there is nothing offline for it to settle
   against, and reserving one for a rescuer the server has never heard of
   would just strand it. A code rescuer still earns the standard rescue
   payout (30 RP + the difficulty item). *Alternative, if you want parity:
   put an item id in the code's reserved bits and pay it out of the
   rescuer's own save on the honour system.*
2. **A code SOS never expires.** There is no job row to expire and nobody
   to expire it, so the hub reports "waiting" forever and the player ends
   it with "Give up" on the expedition board (which applies the normal
   collapse penalty, exactly as a board expiry does). Canon Wonder Mail
   also had no clock. *Alternative: a local deadline after N days.*
3. **The rescue marker is clamped to floor 5.** `MissionSchema.targetFloor`
   is capped at 5, so a code for floor 47 stands its marker on floor 5 —
   the same clamp `rescueJobToMission` already takes for board jobs. The
   code itself carries the true floor. Unclamping means moving the
   contract, which is a change on both sides of the wire.
4. **Codes are refused for the pit, raids and dojo bouts.** A pit rescuer
   cannot reconstruct the level-5 copies, a raid def wears a borrowed
   dungeon's id, and a bout is not a place anyone can be sent to. The dojo
   case is newly guarded here; the other two already were.
5. **~~`mission` is in the format but does nothing yet.~~ Done
   2026-09-28** — see "Mission codes" below.
6. **The mission-type taxonomy is NOT in this change.** Doc 16 §SOS asks
   for it "if it falls out naturally"; it does not — it shares nothing with
   the code format and belongs with the bulletin board's generator. Doc 16
   and doc 30 now say so explicitly rather than implying it shipped.
7. **No new `balance.config` knob.** Nothing here is a tuning number: the
   code length, alphabet and field widths are a wire format (changing one
   is a format-version bump, not a tune), and the payout deliberately
   reuses `RESCUE_REWARD_RP` / `RESCUE_REWARD_ITEMS` so an offline rescue is
   worth exactly what a board one is.

## Mission codes (2026-09-28)

Owner decision: a mission code is minted by the standard code system — the
same encoder, alphabet and checksum as the other kinds. No new format, no
server round trip. The wire format of every kind is unchanged.

- **Issue.** The rescue-code dialog's *Share an expedition* section mints
  `kind: 'mission'`, floor 1, no species, for an open dungeon (Previous /
  Next buttons, not a native select, because a pad's A opens a select's OS
  dropdown and cannot drive it) and a seed rolled like a fresh run's
  (`RescueCodeService.missionCodeFor` / `freshMissionSeed`). *New seed*
  rerolls; the issuer can start on it too.
- **Redeem.** A typed mission code turns Use into *Start run on this seed*.
  `RescueCodeService.startMissionRun` closes every dialog, pins the seed
  (`DungeonRunService.pinNextRunSeed`) and calls the square's own
  `launchRun` through `HubWorldScene.openDebugRun`, reached structurally
  through `SceneService` the way the test API reaches it. The pin is
  dropped afterwards either way.
- **Gates, said up front in words.** In a run, not in the square, dungeon
  not unlocked (`ProgressService.isUnlocked`), a frozen SOS run, a parked
  expedition in that dungeon (the hub would resume it on ITS seed), or a
  carried rescue there (its seed would win over the pin). Each is a keyed
  sentence in the status line.
- **i18n.** The mission copy and every decode error are keyed under the
  story packs' `rescue_code` block (en/es/ja). `decodeRescueCode` failures
  now carry `params` for that. The dialog's older SOS / A-OK copy is still
  inline English.

Known warts, both outside this change's lane:

- `openDebugRun` is a player path now, under a debug-sounding name. It
  has always been exactly `launchRun` without the gate dialog. Renaming it
  means editing the hub scene.
- `DungeonRunService.pinNextRunSeed`'s doc still says "e2e only".
