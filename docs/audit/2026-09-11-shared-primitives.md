# Audit — shared primitives duplicated across the six town features

**Date:** 2026-09-11
**Branch audited:** `fleet/job-472` at `7d68700`
**Scope:** small computations written more than once — randomness, day keys,
ticket ledgers, tuning constants, grid/placement math, paging.
**This is an audit. No source, test, config or i18n file was changed.**
The only file added is this one.

Standard audited against: `CLAUDE.md` § "Canonical helpers —
never re-inline these" and `../../guidelines/PROJECT.md`.

---

## The two cheap questions, answered first

### 1. Is there exactly ONE definition of "today" reachable from a save write?

**No. There are two definitions, five implementations, and six call sites —
and both definitions write into the same RxDB document.**

| implementation | file:line | day boundary | what it stamps into the save |
|---|---|---|---|
| `utcDayKey(date)` | `libs/pmd-shared/pmd-contracts/src/daily-gen.ts:29` | **UTC** | `pmdTownRecords.fishing.ticketDayKey` / `.contestDayKey` |
| `localDayKey(now)` | `src/app/shared/lib/minigames/yard-tickets.ts:49` | **UTC** (misnamed — see F2) | `pmdTownRecords.yard.day` |
| `TownRecordsService.dayKey(now)` | `src/app/core/services/town-records/town-records.service.ts:66` | **local calendar** | `pmdTownRecords.dojo.ticketDay` |
| `ticketDayKey(now)` | `src/app/shared/lib/multiplayer/dojo-tickets.ts:28` | **local calendar** | `pmdProfile.activityTickets.day` |
| inline `new Date().toISOString().slice(0, 10)` | `src/app/core/scenes/plot/plot.scene.ts:1109` | UTC | nothing (picks a resident line) |
| inline `new Date().toISOString().slice(0, 10)` | `src/app/shared/components/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component.ts:353` | UTC | nothing (picks shop stock) |

`TownRecordsService.dayKey` and `ticketDayKey` are **byte-for-byte the same
computation** written twice (`getFullYear`/`getMonth`+1/`getDate`, each
`padStart(2,'0')`).

Details and consequences in **F2**.

### 2. Is there exactly ONE `pmdTownRecords` document id?

**Yes — the id is `'main'` everywhere, and nothing writes `'town'`.** Verified
by `grep -rn "'town'" --include='*.ts' src`: the only hit is a Team Log tab key
(`team-log-dialog.component.ts:212`), unrelated to the save.

But the id is *declared* in five places across three files, and the doc is read
through **three** different access paths:

- `src/app/core/services/database/database.service.ts:523,536,553` — bare `'main'` literals
- `src/app/core/services/save/save.service.ts:41` — `const TOWN_RECORDS_ID = 'main'`
- `src/app/core/services/save/save.service.ts:1079` — bare `'main'` literal (restore path)
- `src/app/core/services/town-records/town-records.service.ts:13` — `const RECORDS_ID = 'main'`
- `src/app/core/services/town-records/town-records.service.ts:53` — a **second**
  `const RECORDS_ID = 'main'`, which does not exist at runtime because it sits
  inside an unterminated block comment (see F1c).

So the merge caught the `'main'`/`'town'` split the ticket describes, but it
left the *ownership* question unanswered — which is F1.

---

## Findings, most serious first

---

### F1 — `getTownRecords`/`updateTownRecords` exists twice, on two services, over one document

**BUG (lost update) · rank 1**

#### What is duplicated

| copy | file:line | reader-fillers | callers |
|---|---|---|---|
| A | `src/app/core/services/database/database.service.ts:521–558` | fills the four `pending*` arrays | `TownRecordsService` (`:72`, `:77`, `:149`) |
| B | `src/app/core/services/save/save.service.ts:438–478` | fills the same four `pending*` arrays | `RegistryService` (`:164,165,186,187,258,259,295,328,349,350,357,365,376,400,407`), `SaveService.getYardRecords/setYardRecords` (`:1152`, `:1161`) |

The two bodies are the same code modulo how they reach the collection
(`this.database!.pmdTownRecords` vs `await this.db.collections()`), and both
end in a whole-document `upsert`.

A third, *partial* read path exists:
`town-records.service.ts:139–143` (`getFishing`) goes straight to
`collections.pmdTownRecords.findOne(RECORDS_ID)` and skips both facades'
default-filling entirely.

#### Real duplication or justified separation?

**Real duplication.** This is not a contract type next to a codec — it is the
same persistence operation on the same singleton row, written twice because
tickets #19/#22 and #24 landed in parallel. `SaveService`'s own header
(`save.service.ts:67–69`) calls itself the *"single choke point for all save
writes (doc 09 §1)"*, and `DatabaseService` copy A violates that claim directly.

#### Does it cause a BUG, or only cost?

**A bug: silent lost updates.** Both copies are read-modify-write over the whole
document with `await` between read and write and no revision check —
`updateTownRecords` even re-reads (`current = await this.getTownRecords()`)
before upserting. Two writers on different facades therefore clobber each other.

Concrete failure: a dojo bout ends and
`dungeon.scene.ts:5523 → TownRecordsService.recordDojoWin` (facade A) reads the
doc; while it awaits, `RegistryService.flush` (facade B) writes
`pendingRegistrations: []` after a successful mint. Facade A's upsert lands last
and restores the *old* `pendingRegistrations`, so the registration is replayed —
and `save.service.ts:1070–1075` documents replaying a stale mint queue as the
exact hazard that "would seal Pokémon this save never had". The mirror case
loses the player's belt.

The window is small but it is a real interleaving, not a theoretical one: both
paths are ordinary `await`ed application code, and the dojo/register surfaces
are reachable from the same hub session.

#### Canonical home

**`SaveService` (copy B).** It is the documented choke point, it already owns
`pmdHome` and `pmdProfile` by the same pattern, and it is the service the sync
layer restores through. `DatabaseService` should keep the collection
registration and drop the pair; `TownRecordsService` should inject `SaveService`
instead of `DatabaseService`, and `getFishing` should go through it too.

Longer term the pair wants a single `mutateTownRecords(fn)` that serializes on a
promise chain, so *any* two town features are safe against each other. That is a
follow-up, not part of the collapse.

#### Effort and blast radius

**Small; can run alone.** 3 source files
(`database.service.ts`, `town-records.service.ts`, `save.service.ts`) plus the
test doubles that stub `getTownRecords` on a database-shaped object
(`dojo-writes-nothing.spec.ts:289–293`, `database.testing.ts:170`). No schema
change, no migration, no i18n. **Must not run in parallel with F2** — both touch
`town-records.service.ts`.

#### F1b — the same doc carries a fourth, dead ledger shape

`pmdTownRecords.tickets?: Record<string, number>` and
`pmdTownRecords.ticketDay?: Record<string, {day, earned}>`
(`database.service.ts:223–226`, schema `database.schema.ts:391–397`) were
declared as the generic per-currency ledger and **nothing ever reads or writes
them** — every facility went on to invent its own fields instead. Cost, not a
bug, but it is a trap: the next ticket that finds them will reasonably assume
they are live.

#### F1c — a merge artifact left an import statement inside a doc comment

`town-records.service.ts:39–60` is **one** block comment. The dojo ticket's
header (39–46) never closes, so it swallows the fishing ticket's import block
(47–51) and its `const RECORDS_ID = 'main'` (53), and finally terminates on the
fishing ticket's own `*/` at line 60. It compiles and lints clean because the
real imports and const are at lines 1–13. It is inert, it is two tickets'
headers stacked, and it is the visible residue of exactly the collision this
audit was commissioned to find. Delete lines 47–53 and close the first comment.

---

### F2 — two definitions of "today" write into the same save document

**BUG (caps reset at two different moments) · rank 2**

#### What is duplicated

The five implementations tabulated above. The four that reach a save write:

| ledger | day key used | boundary | where stored |
|---|---|---|---|
| fishing tickets | `utcDayKey` (`fishing.service.ts:326`) | UTC | `pmdTownRecords.fishing` |
| yard play tickets | `localDayKey()` (`table-session.service.ts:421`) | UTC | `pmdTownRecords.yard` |
| dojo win tickets | `TownRecordsService.dayKey` (`town-records.service.ts:88,101`) | **local** | `pmdTownRecords.dojo` |
| spar activity tickets | `ticketDayKey` (`dojo-tickets.ts:46`, via `save.service.ts:126`) | **local** | `pmdProfile.activityTickets` |

#### Real duplication or justified separation?

Mostly real duplication, with one line of genuine justification that has been
over-applied.

- `TownRecordsService.dayKey` vs `ticketDayKey` — **pure duplication.**
  Identical bodies, same semantics, two files, written by two tickets.
- Local-vs-UTC is a **defensible design split**: `dojo-tickets.ts:9–14` argues
  well that a pacing cap should follow the player's own midnight, and
  `daily-gen.ts:29` is UTC because the daily board must be identical across
  clients. Both arguments are correct *in isolation*.
- What is **not** defensible is that both live in one save with no marker
  saying which is which, and that the choice was made per-ticket rather than
  per-purpose. Fishing tickets are a purely local pacing cap and use UTC;
  dojo tickets are the same kind of cap and use local. Nothing about the two
  features justifies the difference.

#### Does it cause a BUG, or only cost?

**Two bugs.**

**(a) `localDayKey` does not do what it says.**
`yard-tickets.ts:49–51`:

```ts
/** Local day key. The caller may pass a server-preferred one instead. */
export function localDayKey(now: Date = new Date()): string {
    return now.toISOString().slice(0, 10);
}
```

`toISOString()` is UTC. The name, the docstring, and the caller's comment at
`table-session.service.ts:419` ("Day key is LOCAL today") all claim local; the
code is UTC. A player at UTC−7 who wins a table at 18:00 local on Monday is
recorded as Tuesday and gets a second full day's `yardTicketCapPerDay` (12)
allowance seven hours early — every day, permanently. That is a 2× cap on the
yard's currency, and the yard is where its prize wall's costs are balanced.

**(b) Caps reset at two different clock times within one session.**
A player at UTC−7 crossing local midnight sees the dojo and spar allowances
refresh at 00:00 local while the fishing and yard allowances refreshed at
17:00 local. The `dojo-tickets.ts` header explicitly sells "one ledger, one cap"
to the player; the save delivers two clocks. The visible symptom is a player
reporting "my tickets reset twice" — correct, and currently unexplainable from
the UI.

Also worth stating: `yard-tickets.ts:6–9` documents the caller as passing a
"server-preferred, local fallback" key "exactly as `RaidScheduleService` does".
`RaidScheduleService.resolve()` really does prefer the server
(`raid/…:56+`); the yard's caller does not — `localDayKey()` with no argument is
the only call. The documented contract is unimplemented.

#### Canonical home

**`libs/pmd-shared/pmd-contracts/src/daily-gen.ts`**, beside `utcDayKey`/`parseDayKey`,
gaining one sibling:

```ts
export function localDayKey(date: Date): string   // real local calendar
```

Then: delete `TownRecordsService.dayKey`, `dojo-tickets.ticketDayKey` and
`yard-tickets.localDayKey`; have all four ledgers import from contracts; and
**decide once** which boundary a pacing cap uses. The recommendation is
local-calendar for every *pacing* cap (dojo, spar, yard, fishing tickets) and
UTC only for *shared-content* keys (the daily board, the fishing contest
species, shop stock) — that split is principled and explains itself.

Note the boundary change is player-visible: it is a one-time cap shift, never a
loss, because every ledger already treats "a different stamp" as a fresh
allowance (`yard-tickets.ts:92`, `dojo-tickets.ts:49`, `fishing-records.ts:71`,
`town-records.service.ts:89`).

#### Effort and blast radius

**Medium; one coordinated change, cannot be split per-feature.** 1 lib file +
6 app files (`town-records.service.ts`, `dojo-tickets.ts`, `yard-tickets.ts`,
`table-session.service.ts`, `fishing.service.ts`, `save.service.ts`) and their
specs. **Must not run in parallel with F1** (`town-records.service.ts`) or
**F3** (`dojo-tickets.ts`, `yard-tickets.ts`).

Fixing (a) alone — rename `localDayKey` to `utcDayKey` at its call site, or make
it actually local — is a 2-line change that can ship immediately and
independently, and it is the single highest value-per-line item in this report.

---

### F3 — four live ticket ledgers, two of them sharing one cap constant with two different meanings

**BUG (the advertised shared cap is not shared) · rank 3**

#### What is duplicated

Four earn/spend/cap implementations, plus the dead fifth from F1b:

| # | ledger | earn/spend rules | cap constant |
|---|---|---|---|
| 1 | `PmdDojoRecord` (`database.service.ts:198–213`) | `TownRecordsService.recordDojoWin` `:99–137` + `dojoTicketsRemainingToday` `:86–91` | `BALANCE.dojoTicketCapPerDay` (**earn** cap) |
| 2 | `TicketLedger` (`dojo-tickets.ts:20–25`) | `ledgerForDay`/`ticketsSpent`/`ticketsRemaining`/`canSpendTicket`/`spendTicket` `:45–92` | `BALANCE.dojoTicketCapPerDay` (**spend** cap) |
| 3 | `YardRecords` (`yard-tickets.ts:29–40`) | `recordYardResult` `:76–114`, `claimYardPrize` `:117–128` | `BALANCE.yardTicketCapPerDay` |
| 4 | `PmdFishingRecord` (`fishing-records.ts:15–31`) | `awardTickets` `:65–82`, prize buy `:115–118` | `BALANCE.fishTicketCapPerDay` (passed as an argument) |

Ledgers 1–3 all live in `pmdTownRecords`; ledger 2 lives on `pmdProfile`.

#### Real duplication or justified separation?

**Separation is justified; the arithmetic is duplicated.** Four *currencies*
with different earn rules and different prize walls is a legitimate design —
`yard-tickets.ts:10–19` makes a good case that the yard's currency must not be
fungible with a combat one. What is duplicated is the mechanism underneath all
four: *stamp a day, roll over on mismatch, grant `min(earned, cap − earnedToday)`,
report what the cap withheld*. That is written four times, once per ticket,
with four different field names for the same three fields
(`ticketDay`/`ticketsToday`, `day`/`spent`, `day`/`earnedToday`,
`ticketDayKey`/`ticketsToday`).

#### Does it cause a BUG, or only cost?

**A bug, and it is already live.** `BALANCE.dojoTicketCapPerDay` (12) is used by
ledger 1 as an **earn** ceiling and by ledger 2 as a **spend** ceiling, on two
separate counters that never see each other. `balance.config.ts:98–104` describes
it as *"Shared daily ticket ceiling across mazes AND sparring"*, and
`dojo-tickets.ts:5–8` promises *"One ledger, one cap: … neither activity can be
farmed past `dojoTicketCapPerDay` by alternating with the other."*

Neither statement is true today:

1. **Mazes never spend.** `spendActivityTicket` has exactly one caller —
   `dojo-session.service.ts:182`, with `'spar'`. `DungeonRunService.startDojoBout`
   (`dungeon-run.service.ts:100–111`) charges nothing. The `'maze'` arm of
   `TicketActivity` (`dojo-tickets.ts:18`) is dead, so the two activities are not
   sharing a pool — one of them is free.
2. **The two counters collide in the UI.** `dojo-dialog.component.ts:286` shows
   `record().tickets` (ledger 1's balance) and `:65` shows `remaining()` from
   ledger 1's earn cap; `spar-lobby.component.ts:138–139` shows
   `dojo.ticketsLeft()` from ledger 2's spend cap next to the line
   `story.dojo.lobby.tickets-shared`. Two screens, both saying "tickets", both
   citing "12", reading two unrelated numbers. A player who earns 12 tickets in
   the dojo and opens the Spar tab sees 12 remaining regardless — and vice versa.

Changing `dojoTicketsPerWin` (2) shifts ledger 1's granularity but not ledger 2's
cap, which is the drift the shared-constant comment at `balance.config.ts:101`
warns about and does not prevent.

#### Canonical home

**One ledger module with a currency key** — `shared/lib/economy/ticket-ledger.ts`
(new; none of the three existing homes is neutral, and `dojo-tickets.ts` living
under `lib/multiplayer/` is already wrong for something the solo dojo depends on):

> **Status, 2026-09-21 (docs passthrough): half taken.** The **move** happened
> — `shared/lib/economy/` exists and `dojo-tickets.ts` lives there now, beside
> `daily-records.ts`, so the "wrong home" half of this finding is closed. The
> **merge** did not: there is no `ticket-ledger.ts` and no `TicketCurrency`.
> `dojo-tickets.ts` and `shared/lib/minigames/yard-tickets.ts` are still two
> modules doing the same job, and the pond's is a third. What did land in
> between is the day-key split (`libs/pmd-shared/pmd-contracts/src/day-key.ts`): every
> ticket cap now stamps `localDayKey`, which removes the specific drift this
> finding was most worried about. Grep `ticket-ledger` and you get nothing.

```ts
type TicketCurrency = 'dojo' | 'yard' | 'pond';
interface TicketLedger { day: string; earned: number; spent: number; held: number }
earn(ledger, dayKey, amount, capPerDay): { ledger, granted, capped }
spend(ledger, amount): { ledger, ok }
```

Stored as `pmdTownRecords.tickets: Record<TicketCurrency, TicketLedger>` — which
is very nearly the dead shape F1b already reserved, so the schema cost is close
to zero. `dojoTicketCapPerDay` then names one thing (an earn cap) and sparring
either gets its own spend cap or genuinely shares the dojo's pool, stated once.

Answering the ticket's question directly: **`dojoTicketCapPerDay` is not the only
cap — it is one of three** (`dojoTicketCapPerDay` 12, `yardTicketCapPerDay` 12,
`fishTicketCapPerDay` 10), and it is the only one doing double duty.

#### Effort and blast radius

**Large; must be one ticket.** ~8 source files, 4 spec files, a schema field and
a save-shape migration decision (the three existing shapes have to be read
forward). **This is the one item that should not be attempted alongside anything
else in this report** — it subsumes F2's day-key work and touches every file F1
touches.

A cheap partial that is worth doing first and carries none of that risk: **split
the constant.** Add `sparTicketCapPerDay` to `balance.config.ts`, point
`dojo-tickets.ticketsRemaining` at it, and correct the two comments. One file,
no behavior change today, and it removes the drift trap.

---

### F4 — `mulberry32` written four times, FNV-1a written six times

**COST, with one determinism trap · rank 4**

#### What is duplicated

`mulberry32` — 4 copies, all functionally identical:

| file:line | exported? |
|---|---|
| `libs/pmd-shared/pmd-contracts/src/rng.ts:18` | **yes**, re-exported from the package index (`index.ts:27`) |
| `src/app/shared/lib/dungeon/rng.ts:11` | no (private; drives `seedGameplayRng`) |
| `src/app/shared/config/shop.config.ts:60` | no (pre-existing) |
| `src/app/shared/config/fishing.config.ts:226` | no (**new**, #19) |

FNV-1a string hashing — 6 copies:

| file:line | symbol | notes |
|---|---|---|
| `libs/pmd-shared/pmd-contracts/src/rng.ts:9` | `hashString` | **canonical**, exported |
| `src/app/shared/config/shop.config.ts:51` | `hashString` | pre-existing |
| `src/app/shared/config/fishing.config.ts:217` | `hashString` | **new** (#19) |
| `src/app/core/services/home/home-residents.service.ts:146` | `hash` | **new** (#23) |
| `src/app/shared/lib/minigames/minigame-def.ts:181` | `hashSerializable` | **new** (#21); JSON-then-FNV |
| `src/app/shared/lib/multiplayer/floor-state.ts:557` | `floorStateHash` | streaming FNV `mix()` over fields |

(`chat-protocol.ts:93` `hashTeamName` is **djb2**, deliberately and correctly a
different algorithm for a local block list — not a copy.
`rng.ts:64` `floorSeedFrom` is FNV-flavored but is a distinct two-round integer
mix, not the string hash — leave it.)

#### Real duplication or justified separation?

**Real duplication for the four `hashString`/`mulberry32` pairs.**
`fishing.config.ts:213–216` states the justification explicitly:

> *FNV-1a + mulberry32, duplicated from rng.ts on purpose (established pattern:
> scripts and seeded day-key pickers stay off the gameplay RNG stream so a
> contest lookup can never consume a gameplay draw).*

The **premise is right and the conclusion does not follow.** Staying off the
global gameplay stream is correct and important. But `@singularity/pmd-contracts`
already exports a standalone `mulberry32` and `hashString` that are *also* off
the gameplay stream — that is precisely why `daily-gen.ts` and `market.ts` use
them — and `fishing.config.ts` is already three lines away from importing from
that package (`fishing.service.ts:3` does). The file's own stated constraint
(*"dependency-free apart from balance.config"* so node scripts can import it)
does not rule contracts out: contracts is plain TypeScript, and `raid-config.ts:7`
already re-exports from it inside this app.

`floorStateHash` and `hashSerializable` are **partially justified**: they hash
different input shapes (a struct walked field-by-field vs a canonicalized
string), and `minigame-def.ts:177–180` honestly labels itself *"Sibling of
`floorStateHash` — same job, same 32-bit output"*. The *shapes* differ; the FNV
core does not, and one shared `fnv1a(seed, n)` mixer would serve both.

#### Does it cause a BUG, or only cost?

**Cost today.** The four `mulberry32` bodies currently produce identical output —
`fishing.config.ts:226–234` drops the canonical `a |= 0` inside the closure but
initializes with `seed | 0`, and every subsequent assignment is already `|0`, so
the two are equivalent for integer seeds. I checked this specifically because it
is the kind of difference that looks cosmetic and is not.

The **latent** bug is real though, and it is a multiplayer one: these hashes and
streams are cross-client agreement primitives. `contestSpeciesForDayKey` must
pick the same fish on every client and offline; `hashSerializable` is the table
protocol's desync fingerprint. Four independently-maintained copies of a
seeded PRNG in a codebase whose first rule is "determinism first" means a
well-intentioned "tidy the bit-twiddling" edit in one copy silently splits the
population, and no golden test covers three of the four.

#### Canonical home

**`libs/pmd-shared/pmd-contracts/src/rng.ts`** — it is already the exported one, already
consumed by both client and api-time, and already the file whose header says
*"Same algorithm on client and server"*.

- `shop.config.ts` and `fishing.config.ts` import `hashString`/`mulberry32` from
  `@singularity/pmd-contracts` and delete their copies (~16 lines each).
- `home-residents.service.ts` imports `hashString`.
- `shared/lib/dungeon/rng.ts` keeps its private copy **only if** someone wants the
  app-side stream to have no lib dependency; otherwise it imports too. Either is
  defensible — say which, in a comment, and stop there.
- `floor-state.ts` / `minigame-def.ts` share one `fnv1aMix(h, n)` and keep their
  own field walks.

#### Effort and blast radius

**Small per file, and each file is independent.** 5 files, no shared file
between them, no schema, no i18n. Golden guard: `combat-replay.golden.spec.ts`
does not cover any of these, so the checks that matter are
`fishing.config.spec.ts`, `shop.config.spec.ts` and `minigame-def`'s specs.
Can run in parallel with everything else here.

---

### F5 — `weightedIndex` — the roulette draw, three times, next to a rule that names it

**COST, in the exact category CLAUDE.md protects · rank 5**

#### What is duplicated

One-draw weighted roulette over a weight array:

| file:line | symbol |
|---|---|
| `src/app/shared/lib/fishing/fishing-roll.ts:47–55` | `weightedIndex(weights)` — **new** (#19) |
| `src/app/shared/lib/dungeon/turn-system/enemy-spawner.ts:66–77` | `pickSpecies(pool)` |
| `src/app/shared/lib/dungeon/turn-system/enemy-ai.ts:613–620` | inline, over move scores |

All three: sum the weights, `gameplayRng() * total`, walk subtracting, return
on `<= 0`, fall back to the last element. All three consume **exactly one draw**.

`fishing-roll.ts:45` even labels its copy *"(enemy-spawner roulette shape)"* —
the author knew it was a copy and had nowhere to put it.

#### Real duplication or justified separation?

**Real duplication, and it is the textbook case the app's own rule describes.**
`CLAUDE.md` says `chance()/randInt()/pick()` in `shared/lib/dungeon/rng.ts` are
canonical *because each consumes exactly one seeded draw*. A weighted pick is
the fourth member of that family and is missing from it, so every feature that
needs one re-derives it.

#### Does it cause a BUG, or only cost?

**Cost, with a determinism-shaped edge.** All three copies agree on draw count
today, so replays are safe. The risk is that the one-draw invariant is
maintained by three separate authors instead of by one helper: a copy that grew a
re-roll (`while (weights[i] === 0)`) would shift the stream for its feature only,
and `fishing-roll.ts:5–9` + `DRAWS_PER_ROLL` shows how carefully the fishing
ticket had to reason about draw counts to avoid exactly that.

#### Canonical home

**`src/app/shared/lib/dungeon/rng.ts`**, beside `chance`/`randInt`/`pick`:

```ts
/** Weighted index into `weights` (one draw). Zero-weight entries never win. */
export function weightedIndex(weights: readonly number[]): number
```

`enemy-spawner.pickSpecies` and `enemy-ai` then become two lines each.

#### Effort and blast radius

**Small, but touches combat.** 4 files. `combat-replay.golden.spec.ts` **must**
stay green byte-identical — that is the whole test for this change, and it is a
good one. Can run in parallel with F1–F4; **must not** run in parallel with any
other combat/RNG refactor.

---

### F6 — the per-tier clamp, four times, one of them against the wrong table

**COST, with a real latent bug · rank 6**

#### What is duplicated

`Math.max(0, Math.min(table.length - 1, Math.floor(tier)))` over a BALANCE
per-tier table:

| file:line | table clamped | concept |
|---|---|---|
| `src/app/shared/lib/home/placement.ts:208–212` (`slotCap`) | `homeSlotsByTier` / `homeExteriorSlotsByTier` | furniture slots |
| `src/app/shared/lib/home/placement.ts:392–394` (`roomsForTier`) | `homeRoomsByTier` | room shapes |
| `src/app/core/services/home/home-residents.service.ts:36–40` (`capacityFor`) | `homeResidentsByTier` | residents |
| `src/app/shared/lib/home/home-snapshot.ts:207` | **`homeSlotsByTier`** | clamping the snapshot's **tier** |
| `src/app/shared/components/dialog/home-visit-dialog/home-visit-dialog.component.ts:439` | `HOME_TIERS` | tier lookup |

#### Real duplication or justified separation?

**Real duplication.** All five answer one question — "what is the valid tier
index?" — and four of them answer it by measuring a *different table*. That only
works because `balance.config.ts:473–479` happens to give
`homeSlotsByTier`, `homeExteriorSlotsByTier`, `homeResidentsByTier` and
`homeRoomsByTier` the same length (5), and `HOME_TIERS` has 5 entries.

#### Does it cause a BUG, or only cost?

**Cost today; a bug the moment a tier is added or a table is shortened.**
`home-snapshot.ts:207` is the sharpest instance: it clamps the *tier field of a
peer's home snapshot* using `homeSlotsByTier.length`, which is a furniture table
that has no business defining the tier range. If a sixth tier ships with rooms
and residents but the slot table is left at 5 entries (entirely plausible — slots
are a separate balance decision), a tier-5 visitor's home renders as tier 4 and
the reviewer's diff shows nothing wrong.

#### Canonical home

**`shared/config/home.config.ts`**, which already owns `HOME_TIERS` and
`homeTier(tier)`:

```ts
export const HOME_TIER_COUNT = HOME_TIERS.length;
export function clampHomeTier(tier: number): number;
```

Every table index then derives from the tier *definition*, not from whichever
table the caller happened to be reading. `balance.config.spec.ts` should assert
all four tables are `HOME_TIER_COUNT` long — that is the check that makes the
collapse safe, and it is worth adding even if the collapse is deferred.

#### Effort and blast radius

**Small; one ticket's worth of files.** 4 files + `home.config.ts` +
`balance.config.spec.ts`. All within the home feature. Can run in parallel with
everything else in this report.

---

### F7 — tuning constants outside `balance.config.ts`

**COST · rank 7**

`CLAUDE.md`: *"Tuning numbers: ALL of them go in `shared/config/balance.config.ts`."*
I counted the numeric literals in the eight new/changed config files and read
each one to separate content from tuning. **Nothing here should be moved without
a decision on where the line is**, which is why this is ranked last.

| file | numeric literals | BALANCE refs | verdict |
|---|---|---|---|
| `yard-personas.ts` | 83 | 3 | **worst offender** |
| `dojo.config.ts` | 53 | 0 | mostly content; 5 real knobs |
| `fishing.config.ts` | 28 | 13 | good; 3 prize prices inline |
| `home.config.ts` | 27 | 5 | clean — tier indices are data |
| `yard-chess-sets.ts` | 18 | 0 | content (piece art) |
| `yard-prizes.ts` | 11 | 0 | 8 prize prices inline |
| `registry.config.ts` | 7 | 0 | clean (a `12 px` in prose) |
| `quick-chat.config.ts` | 5 | 0 | clean (content only) |

**Worst offender — `src/app/shared/config/yard-personas.ts`.** The file puts two
knobs in BALANCE (`yardAlakazamDepth` `:181`, `yardMunchlaxCaptureBias` `:222`)
and then writes eight more inline beside them:

- `:117–118` — `CENTRE_BONUS[…] + CENTRE_BONUS[…]`, weighted `centre * 2`
- `:97` — `CENTRE_BONUS = [0, 1, 2, 3, 3, 2, 1, 0]`
- `:143` — mate score `±100_000`
- `:262–264` — Gummi Drop persona weights: `gives ? -1000 : 0`,
  `threats(seat) * 10`, `threats(opponent) * 8`
- `:260` — center-column preference `3 - |col - centre|`

Every one of these changes how hard a persona plays, which is the definition of
a tuning knob, and the file's siblings for those knobs are already in BALANCE.
The **`PIECE_VALUE` table (`:85–89`, 100/320/330/500/900) is NOT tuning** — those
are the standard published chess piece values, closer to `FEN_PIECES` than to a
balance knob, and moving them to `balance.config.ts` would make that file worse.

**Second — `dojo.config.ts`.** 0 BALANCE references, but 48 of its 53 literals are
content (dex numbers, opponent levels, move counts) and belong exactly where they
are. The 5 that are tuning are the `levelCap` values in `DOJO_RULESETS`
(`:100–108`: 15/20/30/40/55) — a difficulty curve, spelled out in a data table,
against a file header that explicitly promises *"Tuning numbers (tickets per win,
the daily cap, hazard densities) live in balance.config.ts like every other
knob"*. The hazard densities kept that promise (`dojoArenaPillarChance` /
`WaterChance` / `TrapChance`, used at `dojo-arena-builder.ts:139,145,152`); the
level caps did not. `dojoArenaSize` (`dojo-arena-builder.ts:54–58`,
13×11/17×13/21×15) is arena *geometry*, and I would leave it with the builder.

**Prize prices — `yard-prizes.ts` (8 `cost:` values, 6–30) and
`fishing.config.ts:204–208` (3 `costTickets:`, 15/40/100).** These are tuning by
the letter of the rule. They are also consistent with the established precedent
of `ITEM_REGISTRY` carrying `buyPrice`/`sellPrice` next to each item —
a price in a catalog row is more readable than a price in a numbered list
elsewhere. **Recommendation: leave them, and amend the CLAUDE.md rule to say
"prices belong with their catalog row; rates, caps and chances belong in
BALANCE".** A rule that the codebase consciously breaks in three places is worse
than a rule with a stated exception.

#### Effort and blast radius

`yard-personas.ts` alone: 1 file + `balance.config.ts` + a spec. Behavior must
not change, which makes it verifiable — the persona specs pin move choices.
The `dojo.config.ts` level caps: 2 files. Both can run in parallel with
everything else. **The CLAUDE.md amendment should be decided before either.**

---

## Deliberately reported as NOT duplication

A finding I cannot defend is worse than no finding, so here is what I looked at
and cleared.

**Roster paging vs contracts paging — justified separation.**
`shared/lib/roster/roster-query.ts` (`RosterQuery`/`RosterPage`, offset paging,
`pageCountFor`/`clampPage` at `:112–119`) and
`libs/pmd-shared/pmd-contracts/src/paging.ts` (`PageQuery`/`Page<T>`, keyset cursors) hold
similar shapes for genuinely different reasons, and `paging.ts:12–17` argues the
keyset case correctly: rows are minted and released while a server list is being
read, so offset paging repeats rows. The local roster is a capped (1,000),
client-owned collection where offset paging is correct and "page 7 of 20" is the
*feature* (`roster-query.ts:9–13`). Two layers, two correct answers. **Leave
them.**
One caveat, not a finding: `RosterQuery.cursor` (`:69`) and
`RosterPage.nextCursor` (`:80`) were added speculatively for the market and
Trade Post tabs and are dead today — the only assignment is
`roster-query.store.ts:18` setting `nextCursor: null`. Harmless; they are two
fields and the rationale is written down.

**`species-filter.ts` — not duplicated at all.** One module, two shaped outputs
(`resolveSpeciesFilter` → array for the RxDB `$in`, `resolveTypeMembers` → Set
for the in-memory path), both from one memoised index. This is the pattern the
other findings wish they followed.

**Chess board coordinates vs `grid-util.ts` — justified separation.**
`minigames/chess/chess-rules.ts` uses a 1-D 64-index board with
`file`/`rank`/`square` (`:56–58`) and its own `ROOK_DIRS`/`BISHOP_DIRS`/
`KNIGHT_DELTAS` (`:78–99`). Those are `[file, rank]` deltas in a board space with
rank 8 at index 0 — a different coordinate convention from the dungeon's
`{x, y}` tile grid, chosen (`:15–19`) for JSON size and hash stability. Forcing
them onto `DIRECTION_OFFSETS` would be a worse codebase. **Leave it.**

**`dojo-arena-builder` seeding the global stream — justified, and documented.**
`dojo-arena-builder.ts:22–29` declares that `buildDojoArena` *owns* the gameplay
stream and does not restore it, matching `DungeonGenerator.generateReachableFloor`;
`dungeon.scene.ts:3322–3333` is the caller and re-seeds afterwards, with a comment
saying so. It is an inconsistency with `withSeededRng` (`rng.ts:53`, introduced
for the Play Yard for the opposite reason), but it is a *stated* contract honored
by its only caller. **Leave it** — and if anyone converts it, the golden at
`combat-replay.golden.spec.ts` is not the guard; the dojo arena's `attempts`
field (`:41–45`) is, by design.

**`Math.random` in the town features — correct, per the two-clocks rule.**
I checked every `Math.random` reachable from the new code.
`share-code.ts:6`, `table-session.service.ts:181` (table seed),
`spar-lobby.component.ts:394` (match seed) and
`dungeon-run.service.ts:91,108,136,152` (run seeds) are all *seed minting* — one
peer rolls once and broadcasts the value, after which every peer replays from it.
That is exactly where `Math.random` is right, and routing them through the seeded
stream would be the bug.
`plot.scene.ts:1072` (which free tile a resident wanders to) and
`main-menu.scene.ts:34` are **player-local cosmetics with no peer** — also correct.
`fishing-roll.ts` correctly uses `chance`/`randInt`/`gameplayRng` throughout and
pins its draw count (`DRAWS_PER_ROLL = 5`, `:43`) — the fishing ticket got this
right and its spec proves it.

One residual worth naming without calling it a finding: nothing calls
`resetGameplayRng()` when a run *ends*. `dungeon.scene.ts:3253` is the only
caller and it fires on entering an unseeded floor. So after any seeded run the
global stream stays on `mulberry32`, and a town-side player-local roll —
`rollBite` is the only one — continues drawing from it. In practice the stream
position after a run is unpredictable (thousands of combat draws), so this is
not exploitable and not a determinism break. It is an ownership smell: a town
roll should not be reading the dungeon's stream at all. If F5 goes ahead, giving
fishing its own `withSeededRng`-style local stream is a two-line rider.

**`hashTeamName` (`chat-protocol.ts:93`) — not a copy.** djb2, deliberately, with
the reason stated (`:89–92`). Left alone.

---

## What I did not get to

Stated plainly, because a gap you cannot see reads as coverage.

1. **`libs/pmd-shared/pmd-contracts` internal duplication.** I read `rng.ts`, `paging.ts`,
   `daily-gen.ts` and skimmed `market.ts`/`register.ts`, but I did **not** audit
   the two rival market vocabularies the ticket mentions, nor the 29 deleted
   exports. That is a contracts-dimension question and I stayed out of it.
2. **The Trade Post (#26).** Not on this branch — `find src -ipath '*trade*'`
   returns nothing. Every statement here about the Trade Post's paging is
   therefore an absence of evidence, not evidence of absence.
3. **The `${x},${y}` tile-key string.** Written inline in **20+** places
   (`dungeon-state.ts` ×9, `turn-engine.ts` ×8, `floor-sync.service.ts` ×3,
   `plot.scene.ts`, `mp-spawn.ts`, `dungeon-item-manager.ts`, …) alongside three
   named helpers that each do it privately — `placement.ts:87` `cellKey`,
   `entity-grid.ts:5` `posKey`, `dungeon-pathfinder.ts:55` `posKey` — plus
   `floor-reachability.ts:44`, which packs into an int instead. This is a
   genuine pervasive duplication and it is **pre-existing**, not a town-ticket
   regression. I did not cost it out, and I would not fix it as part of this
   epic's cleanup: it is a 25-file sweep for a readability win, which is the
   shape of change this audit exists to discourage.
4. **The 4-neighbor delta table**, written inline at `placement.ts:189–194`,
   `floor-reachability.ts:52–57`, `chess-rules.ts:96–99` (as `ROOK_DIRS`),
   `gummi-drop.ts:71–76` (as `RAYS`), `mp-spawn.ts:23–31`,
   `dungeon.scene.ts:3575–3578`. `grid-util.ts` has only the 8-direction table.
   Adding `ORTHO_OFFSETS` there would collapse three of the six honestly; the
   chess and Gummi Drop ones are in their own coordinate spaces and should stay.
   I did not write this up as a full finding because the shared subset is small
   and the blast radius crosses four features for little gain.
5. **BFS flood fills** (`placement.reachableFrom:178`,
   `floor-reachability.isReachableOnFoot:35`, `mp-spawn.assignSpawnTiles:14`,
   `range-resolver.ts:258`) share a shape but differ in what they return, what
   they bound, and — critically for `mp-spawn` — in *neighbor ordering*, which
   is load-bearing for cross-client agreement. I judged a shared BFS to be a
   worse abstraction than four honest ones and did not pursue it.
6. **Runtime verification.** No Playwright (fleet jobs are exempt) and no
   `ng serve` probing. Every claim here is from reading source and grep;
   F2(a), F3(1) and F3(2) are the three I would most want confirmed at runtime
   before fixing, and all three are cheap to confirm with
   `window.__pmdTestApi`.
7. **`pnpm run test`** was not run — this change adds one Markdown file and
   touches no source. `pnpm exec eslint .` **was** run and is **clean**.

---

## Prioritized worklist

### Fix first

| # | item | why now | files | parallel-safe? |
|---|---|---|---|---|
| 1 | **F2(a)** — `localDayKey` is UTC, not local | 2-line fix for a permanent 2× yard ticket cap; highest value per line in this report | `yard-tickets.ts` | ✅ yes |
| 2 | **F1** — collapse `get/updateTownRecords` onto `SaveService` | the only *live* correctness bug (lost update / replayed mint queue) | `database.service.ts`, `save.service.ts`, `town-records.service.ts` + 2 test doubles | ⛔ conflicts with #4 |
| 3 | **F3 partial** — split `dojoTicketCapPerDay` into earn and spend caps; correct the two comments that claim a shared pool | removes the drift trap without the full ledger rewrite; makes the UI collision explainable | `balance.config.ts`, `dojo-tickets.ts` | ⛔ conflicts with #4 |

### Fix next

| # | item | files | parallel-safe? |
|---|---|---|---|
| 4 | **F2 full** — one `localDayKey`/`utcDayKey` pair in `pmd-contracts`; every ledger imports it; one stated rule for which boundary a cap uses | 1 lib + 6 app files | ⛔ conflicts with #2 and #3 |
| 5 | **F4** — `hashString`/`mulberry32` from `@singularity/pmd-contracts` | `fishing.config.ts`, `shop.config.ts`, `home-residents.service.ts`, optionally `dungeon/rng.ts` | ✅ yes |
| 6 | **F5** — `weightedIndex` into `dungeon/rng.ts` | `rng.ts`, `fishing-roll.ts`, `enemy-spawner.ts`, `enemy-ai.ts` | ✅ yes, but ⛔ against any other RNG work |
| 7 | **F6** — `clampHomeTier` in `home.config.ts` + a length assertion in `balance.config.spec.ts` | 4 home files + `home.config.ts` + 1 spec | ✅ yes |
| 8 | **F1c** — close the comment, delete the orphaned import block | `town-records.service.ts:39–53` | fold into #2 |

### Decide before doing

| # | item | the decision |
|---|---|---|
| 9 | **F7** — the CLAUDE.md tuning rule | Amend it to *"prices belong with their catalog row; rates, caps and chances belong in BALANCE"*, or move 11 prize prices. Decide first; the code change is trivial either way. |
| 10 | **F7 / `yard-personas.ts`** | 8 persona weights to BALANCE. Blocked on #9. |
| 11 | **F7 / `dojo.config.ts`** | 5 `levelCap` values to BALANCE — the file header already promises this. Blocked on #9. |
| 12 | **F3 full** — one ledger with a currency key | Real design work and a save-shape decision. **Subsumes #4 and overlaps #2 and #3 — schedule it after all of them, as its own ticket, or not at all.** |

### Leave alone

- Roster paging vs contracts keyset paging (justified separation).
- Chess coordinates vs `grid-util` (different coordinate space, on purpose).
- `dojo-arena-builder`'s stream ownership (a stated contract, honored).
- `Math.random` at every seed-minting and player-local-cosmetic site (correct).
- `hashTeamName` (a different algorithm for a different job).
- `PIECE_VALUE` in `yard-personas.ts` (published chess values, not a knob).
- The `${x},${y}` sweep (pre-existing, 25 files, readability-only).

### Must not run concurrently

- **#2 ↔ #4 ↔ #12** — all three rewrite `town-records.service.ts`.
- **#3 ↔ #4 ↔ #12** — all three rewrite `dojo-tickets.ts`.
- **#1 ↔ #4** — both rewrite `yard-tickets.ts`. (#1 is two lines; land it first
  and #4 rebases trivially.)
- **#6 ↔ any combat/RNG refactor** — `combat-replay.golden.spec.ts` must stay
  byte-identical, and two concurrent stream changes make a golden diff
  unattributable.

Everything else in this report touches disjoint files and can be worked in
parallel — which is, given how this epic went, the point of saying so.
