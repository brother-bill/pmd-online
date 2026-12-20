# 26 — Minigames: the Play Yard, shared tables, and the games on them

<!-- doc-followups-baseline: 3 -->

_Provenance: **written by the owner** (PR #18, 2026-09-11). Automated jobs have since edited it in place as each part shipped._

_Status: first pass, 2026-09-09. One of the six feature documents under
[doc 19](19-town-features.md), whose §1 (the three rules), §5/§5.1 (authority,
cosmetic results) and §8 (the table protocol as shared infrastructure) bind
this document. [Doc 21 §4](21-progression-web.md) already designed Munchlax's
rock-paper-scissors and the well's coin flip, and tickets **#155** (RPS)
and **#153** (coin flip) are filed against that design — this document does
not redesign either; it builds the yard those two interactions open onto._

**The owner's ask:** *"minigames (players online in a lobby should be able to
interact with the same objects to trigger some kind of minigame events), one
example is a chess board. Need to come up with a few different minigame ideas
that players can place in their base or maybe unlock in the hubworld (players
should know what features they need to unlock somehow)."*

---

## §1 Fiction and unlock — the Play Yard

Doc 21 §4's row for Munchlax already says what his rock-paper-scissors gates:
**"Opens the Play Yard branch; a 5-day win streak yields a key."** The Play
Yard is that branch, made a place. It is the patch of ground behind the
`party` station (Munchlax's post at 388,264 in `hub-world.scene.ts`) where the
town's tables used to stand before nobody could remember whose turn it was.
Munchlax remembers. He remembers every game he has ever lost, individually, by
opponent, which is the joke — doc 20 §4 gives him *delighted, competitive, a
terrible liar*, whose want is "a rematch with anyone who has beaten him" and
who dislikes nobody. That last fact is load-bearing for RPS (his tell is
honest because he cannot lie — doc 21 §4) and it is load-bearing here too: he
is the one keeper in the Charter (doc 19 §2.1) who *wants* you to unlock his
feature, and his hint line says so without subtlety.

**Unlock**, as data in `shared/config/town/town-features.ts` (doc 19 §3):

```ts
{ id: 'yard', station: 'yard', keeper: 'munchlax', beat: 'square.yard',
  keyBase: 'story.square.yard',
  unlock: { kind: 'any', of: [
    { kind: 'key',   keyId: 'yard-key' },                 // RPS 5-day streak (doc 21 §4)
    { kind: 'token', tokenId: 'acorn', count: 5 },        // the slow path (doc 21 §4.1)
  ] },
  slowPath: { kind: 'token', tokenId: 'acorn', count: 5 } }
```

Both paths are local (OFF-1). The streak is the fast, daily, missable-only-
as-a-streak path; five acorns from Tiny Woods revisits (doc 21 §2.4b) is the
path for the player who plays on Saturday afternoons. Neither touches the
network.

**Tables are shared objects.** The yard holds a fixed set of `TableProp`s
(§3.4). Walking up to one and pressing interact opens that table's lobby;
anyone in the party who walks up to the *same* prop joins the *same* table —
as a seat if one is free, as a spectator otherwise. That is the "players
online in a lobby should be able to interact with the same objects" ask, and
it falls out of one rule: **a table's identity is the prop, not the dialog.**
Two players opening the chess table from either end of the yard are at one
board.

**The cast plays too.** When a table has no second human, the seat is offered
to an NPC from doc 20 §4, and their want and grudge decide how they play and
what they say (§4): Munchlax plays every game like it is his rematch; Kecleon
(green) plays to win *fast* ("I have a shop"); Persian plays a slow, correct
game and comments on your tempo; Chansey resigns the moment a position is
"not in order". The lines are `story.yard.<npc>.*` keys. Nobody joins the
game without a want and a grudge (doc 20 §4.4).

**Discoverability.** Before the yard is remembered, the Charter page shows
its row as *Forgotten* with Munchlax's hint (`story.square.yard.hint`):
"There were tables. There were **so many** tables. Beat me five mornings
running and I'll show you where they went. …Or bring acorns. The gang keeps
acorns." The yard's prop is a gray, overgrown table in the hub with the
`.closed` line on interact; the board gets `story.square.yard.notice` on the
day it opens. All three are doc 19 §2.1's pattern, nothing new.

---

## §2 The minigame contract

Every game on a table is a **pure, deterministic, serializable state
machine.** This is the same discipline as `floor-state.ts`'s reducer, for the
same reason: two peers who apply the same ordered inputs to the same seed must
arrive at the same state, and a hash must be able to say so.

```ts
// shared/lib/minigames/minigame.ts
export interface MinigameResult {
  /** seat indices that won; empty = draw */
  winners: readonly number[];
  reason: 'checkmate' | 'resign' | 'timeout' | 'draw' | 'complete' | 'abandon';
}

export interface MinigameDef<S, M> {
  id: MinigameId;                           // 'chess' | 'gummi-drop' | 'concentration' | …
  nameKey: string;                          // i18n
  minSeats: number;
  maxSeats: number;
  spectators: boolean;
  /** Build the opening state. `seed` is the table seed; seats are 0..n-1 in join order. */
  init(seed: number, seats: number): S;
  /** Every legal move for a seat. Empty ⇒ that seat cannot move now. */
  legal(state: S, seat: number): readonly M[];
  /** Pure transition. Throws on an illegal move — the host never calls it without `legal()` first. */
  apply(state: S, seat: number, move: M): S;
  /** Non-null once the game is over. */
  terminal(state: S): MinigameResult | null;
  /** Optional NPC policy. `rng` is a seeded draw (`() => number`), never `Math.random`. */
  ai?(state: S, seat: number, rng: () => number, persona: YardPersona): M;
  /** Stable hash for desync checks; same contract as `floorStateHash`. */
  hash(state: S): number;
  /** Which seat moves next, or null when the game is simultaneous / over. */
  toMove(state: S): number | null;
}
```

**Rules of the contract, each one a spec:**

1. **No wall clock in state.** Clocks (§3.3) are a *table* concern layered
   on top; a game's state never contains a timestamp. That is what makes
   snapshot resync trivially correct and what makes the a11y default (no
   time pressure, §8) free.
2. **RNG is the table seed only.** Games that need randomness (the
   Concentration shuffle, Munchlax's move choice) draw from a PRNG seeded
   from `tableSeed` through the shared helpers in `shared/lib/util/rng.ts`
   (`chance()` / `randInt()` / `pick()`, one draw each — `CLAUDE.md`). The
   table seed is chosen by the opener and carried in `tblOpen`, so the
   shuffle is bucket 1 (doc 10 §2.1): identical everywhere by construction.
   Games with no randomness (chess, Gummi Drop) ignore the seed.
3. **`legal()` is the only validator.** The host rejects an intent iff the
   move is not in `legal(state, seat)`. A game that needs extra checks puts
   them in `legal()`, not in the host.
4. **Serializable state.** Plain JSON, no classes, no `Map`, so `tblSnap`
   can carry it and `hash()` can be reproduced in a spec.
5. **NPC policies obey `legal()`** and are bounded in work (§4.1's node
   cap); an AI that runs past the budget returns the best move found so far,
   never blocks a frame.

The registry is ~~`shared/config/minigame-registry.ts`~~ — it shipped as
**`shared/lib/minigames/yard-games.ts`**, `YARD_GAMES: Record<string,
YardGame>` (+ `YARD_GAME_IDS`), beside the game implementations rather than in
`config/`. `MINIGAMES` / `MinigameId` do not exist; the per-game contract type
is `MinigameDef` in `shared/lib/minigames/minigame-def.ts`, which does. And
the yard's
tables, the home's table furniture and the dojo's sparring lobby (doc 25) all
look games up there.

---

## §3 The table protocol

Doc 19 §8 names this as shared infrastructure: **one generic seq'd table,
built once, used by minigames and by doc 25's sparring lobby.** It is the
floor protocol with the floor-specific parts removed.

### 3.1 What is lifted from floor sync, and what is copied

`FloorHost` (`features/multiplayer/lib/floor-host.ts`) is `private emit(body)`
minting `seq: this.nextSeq++` (`:34-36`), `resumeFrom(seq)` for host
migration (`:30-32`), and a validate-intent → ordered-events method. The
reducer side (`floor-state.ts`) is `applyEvent` dropping `event.seq <=
state.seq` (`:240`), `floorStateHash` (`:406`) and the gap → snapshot rule in
`floor-sync.service.ts` (`:507-510`). None of that is floor-specific except
the event vocabulary.

| Piece | Reuse | Home |
|---|---|---|
| seq minting, `resumeFrom`, host election (lowest peerId) | **lift** into `SeqTable<S,M>` | `features/multiplayer/lib/seq-table.ts` |
| stale-seq drop, gap detection, snapshot request | **lift** | same |
| 5 s hash cadence (`BALANCE.floorHashIntervalMs`), mismatch → snapshot | **copy the rule**, generic over `def.hash` | `TableSessionService` (the proposal called it `TableSyncService`) |
| `FloorSimState` peers/rounds/enemies | **not used** — a table has seats, not rounds | — |
| `MAX_PEERS`, presence sweep strikes (`protocol.ts:229-240`) | **copy** the constants, not the code | shipped in `seq-table.ts` itself; the leave grace is `BALANCE.yardLeaveGraceMs`; no separate `table-protocol.ts` was created |

Floor sync itself is *not* refactored onto `SeqTable` in this milestone —
`combat-replay.golden.spec.ts` and `floor-sim.spec.ts` guard it, and a table
does not need rounds. The two share the seq/snapshot idiom by construction and
may converge later; saying so here is what stops T4 from touching
`floor-state.ts`.

### 3.2 Wire shape

Six Trystero actions on the existing party room, registered in
`PartySessionService.joinParty()` next to `emote` (`party-session.service.ts:
257-262`). Trystero action names are capped at 12 bytes, hence the spelling:

| action | direction | payload |
|---|---|---|
| `tblOpen` | broadcast | `{ tableId, propId, gameId, seed, hostId, maxSeats }` |
| `tblJoin` | peer → host | `{ tableId, asSpectator: 0\|1 }` |
| `tblLeave` | broadcast | `{ tableId }` |
| `tblIntent` | peer → host | `{ tableId, seat, move: M, sentAt }` |
| `tblEvent` | host → all | `{ tableId, seq, body: TableEventBody<M> }` |
| `tblSnap` | host → one | `{ tableId, seq, seats, spectators, status, state: S }` (targeted, as `snap` is) |

> **As shipped (corrected 2026-09-21).** The six actions minted in
> `PartySessionService` are `tblIntent`, `tblEvent`, `tblHello`, `tblBye`,
> `tblSnapReq` and `tblSnap` (`party-session.service.ts:559-564`). The
> proposal's `tblOpen` / `tblJoin` / `tblLeave` were folded into
> `tblHello` / `tblBye`: the opener's table description and a joiner's seat
> request are both a hello, and a resign and a departure are both a bye.
> Everything else in this section — payload shapes, the opener-hosts rule,
> seats by join order, `def.legal()` as the sole validator — is what shipped.
> Every `tblOpen` / `tblJoin` / `tblLeave` mention below is a proposal name,
> not a grep target.

`TableEventBody` is small and closed:

```ts
type TableEventBody<M> =
  | { kind: 'seated';    peerId: string; seat: number }
  | { kind: 'watching';  peerId: string }
  | { kind: 'left';      peerId: string; resigned: boolean }
  | { kind: 'started';   seats: readonly string[] }        // peerIds by seat; NPC seats = 'npc:<persona>'
  | { kind: 'moved';     seat: number; move: M }
  | { kind: 'resigned';  seat: number }
  | { kind: 'drawOffer'; seat: number; accepted?: boolean }
  | { kind: 'ended';     result: MinigameResult }
  | { kind: 'hostChanged'; hostId: string }
  | { kind: 'stateHash'; hash: number };                   // does not consume a seq, as on floors
```

`tableId` is `${propId}:${openedAtSeq}` so a prop can be reopened after a
game without colliding with a stale snapshot. Every client keeps
`Map<tableId, TableView>`; events for tables you are not seated at or
watching are dropped at the transport, which is the same "one channel, many
scopes" idiom floors use with the `floor` field.

### 3.3 Host rules

- **The opener hosts.** `hostId` in `tblOpen` is the opener's `selfId`.
  Migration on host drop uses the floor rule — lowest peerId among the
  *seated* — so a dropped host's table survives if anyone else is seated; a
  table with one seat and no host is simply gone, and the client shows the
  authored "the table went quiet" line.
- **Seats by join order**, `0..maxSeats-1`; a `tblJoin` after seats fill is
  answered with `watching` if `def.spectators`, else rejected silently (the
  requester's UI shows "full").
- **Intents are validated with `def.legal()`** and ordered as `moved` events.
  The host applies `def.apply()` to its own copy; everyone applies the same
  on receipt. NPC seats are moved by the host (it calls `def.ai()` on its
  turn and emits `moved` like any other seat), so an NPC game is still an
  ordered event log and a spectator sees it identically.
- **`started`** is emitted when every seat is filled and every human has
  pressed Ready, or when the opener presses Start with NPC fill-in for empty
  seats (§4's persona picker).
- **Resign / timeout / leave.** `tblLeave` from a seated peer is a resign;
  leaving the scene (presence location changes away from `'yard'` / `'plot'`)
  is a resign after `BALANCE.yardLeaveGraceMs` (20 s, measured on the
  host's `BALANCE.yardTableSweepMs` seat sweep) so a phone backgrounding for
  a moment does not forfeit. Timeouts exist only when a
  clock was enabled (§8).
- **Desync.** Host broadcasts `stateHash` every `BALANCE.yardHashEvery`
  moves (**8** — the proposal's default of 4 was doubled when it shipped, and
  the owner kept the shipped value on 2026-09-28); a mismatch requests
  `tblSnap`. A seq gap requests
  `tblSnap`. Both are the floor rules verbatim.
- **Host-side sanity.** Since `legal()` is pure and both sides hold the
  state, a modified client cannot make an illegal move stick — the host
  refuses it. What a modified client *can* do is resign for someone else
  (`resigned` carries `seat`); the host checks that the sending peer owns
  the seat. Cheating in a cosmetic-only game buys nothing (doc 19 §5.1), so
  this is the whole of the anti-tamper story and it is stated rather than
  hidden.

### 3.4 Table objects: yard props and home furniture

A table is a `TableProp` — a sprite in the yard scene at a fixed point, with a
`propId`, a `gameId`, and an interact radius (`STATION_RADIUS`, 56 px, as every
hub station). The yard ships with **one prop per launch game** plus a spare
"any game" table. (`shared/config/yard-props.ts` was never created — the
station ids `yard` / `yard-chess` / `yard-gummi` / `yard-memory` live with the
hub's other stations, and `yard-chess-sets.ts` holds the piece art.) Interact opens
`TableDialogComponent` (§6) for that prop: if a `tblOpen` for the prop is
already live in the party, you join it; otherwise you open it and host.

At home (doc 22 §5), a furniture item with `table: minigameId` in the
furniture registry is the same prop under a different roof: placing a chess
table in your house creates a `TableProp` with `propId = home:<furnitureInstanceId>`,
and a visiting party member walks up to it exactly as in the yard. Presence
`location` carries `'yard'` or `'plot'` (doc 19 §8) so the sidebar and the
grace rule know where everyone is.

**Art.** No chessboard, no table, no board of any kind exists on the CDN
(asset audit, doc 19 §8). The yard's props ship as a **primitive-drawn table
top** (a 32×24 rounded rect in the hub palette with the game's icon glyph
drawn in `addCrispText`) behind the same `?debug`-visible "PLACEHOLDER PROP"
label the guild interior once used. The boards themselves are DOM (§6) and need no
art. When a table sprite lands under doc 22 §8's furniture pipeline, the prop
swaps its texture and nothing else changes.

---

## §4 The launch set

Three tables, chosen for three reasons: chess because the owner named it and
because it is the hardest test of the contract (if chess fits, anything
fits); Gummi Drop because it needs no art (the nineteen `Gummi_*` item
sprites are CDN-verified, `item-registry.ts:109-124`) and plays in a minute;
Concentration because it is the one game that exercises seeded randomness
and the portrait loader, and it scales to four seats.

### 4.1 Chess

**Rules, complete:** standard FIDE movement; castling both sides with the
usual three conditions (unmoved king and rook, empty between, king not in,
through or into check); en passant on the immediately following move only;
promotion to queen, rook, bishop or knight (the move carries `promo`);
check and checkmate; stalemate = draw; **threefold repetition** (position
key = piece placement + side to move + castling rights + en-passant square,
counted over the move list); **fifty-move rule** (100 half-moves without
capture or pawn move, claimable — the UI offers the claim rather than ending
the game automatically, matching over-the-board practice and keeping
`terminal()` pure); insufficient material (K v K, K+B v K, K+N v K, K+B v K+B
same color) = draw; resign; draw by agreement via `drawOffer`.

**State** is a 64-entry board of `{ side: 0|1, kind: 'k'|'q'|'r'|'b'|'n'|'p' } | null`,
side to move, castling rights bitfield, en-passant file, half-move clock,
and a compact move list (`from,to,promo?` triples — the list is what
`legal()` reads for repetition, and what the move panel renders). `hash()`
folds the same fields as the repetition key plus the half-move clock.

**Rendering** (§6): the board is a CSS grid. **Pieces are Pokémon.** Each
side is a fixed, themed species set, chosen for comedy and legibility at
sprite scale and drawn with the existing `PokemonLoaderService` idle frame
(`Idle` down-facing, the hub NPC animation set — the asset epic's on-demand
loading makes this cheap):

| Piece | Side 0 — the Bidoof gang's set | Side 1 — Team Rascal's set |
|---|---|---|
| King | Bidoof (the boss, obviously) | Sableye (Bimble) |
| Queen | Bibarel | Zangoose (Kit) |
| Rook | Kangaskhan ×2 | Croagunk (Doss) ×2 |
| Bishop | Wobbuffet ×2 | Murkrow ×2 |
| Knight | Ponyta ×2 | Mudbray ×2 |
| Pawn | Bidoof ×8 (the gang, plus recruits) | Rattata ×8 |

Fixed sets rather than roster-derived, on purpose: a roster-derived board is
illegible (which of your four Water-types is the rook?) and species with no
sprite fall back to Substitute. Side 1 uses Rascal's cast from doc 20 §4.3,
which is a free characterization win. Each cell also carries a text label
(`♔ ♕ ♖ ♗ ♘ ♙` glyph + side name) for §8, and a high-contrast outline per
side, so the sprites are decoration over an accessible board, not the board.

**NPC policies** (`persona` from `YardPersona`, §4.4):

- *Munchlax* — random legal move with a strong bias to captures and to
  giving check (`BALANCE.yardMunchlaxCaptureBias`, 0.75 as shipped). This is his
  tell made mechanical: he cannot resist taking a piece, and a player who
  offers one gets a free tempo. He talks about it (`story.yard.munchlax.
  took-it.1`: "I took it. I know. I *know*.").
- *Alakazam* — minimax with alpha-beta, depth 3, material + mobility
  evaluation, **node cap** `BALANCE.yardAlakazamNodeCap` (8 000 as shipped;
  proposed as `yardAiNodeCap`, 60 000 — corrected 2026-10-12, §5) after
  which the best move so far is returned. Synchronous, on the host's main
  thread, budgeted: at depth 3 with alpha-beta and a node cap a typical
  middlegame evaluates in well under 100 ms on a phone. A Web Worker is
  *not* used — it would need the pure game module bundled twice and the
  budget makes it unnecessary; revisit if depth 4 is ever wanted.
- *Persian* — Alakazam's search at depth 2 plus a positional term that
  prefers exchanges when ahead ("interest compounds"); slowest talker.
- *Kecleon (green)* — depth 1 with capture bias; resigns when down a rook
  ("I have a *shop*").
- *Chansey* — depth 2; offers a draw in any symmetrical position and
  resigns on any doubled pawn ("that is not in order").

All five run through the same `ai()` with `persona` selecting the policy, so
adding a persona is one table row.

### 4.2 Gummi Drop

Connect-four on a 7×6 board. Two seats, no randomness, `legal()` is the set
of non-full columns, `apply()` drops, `terminal()` checks four-in-a-row in
four directions or a full board. Pieces are two Gummi item sprites chosen
by side — Blue Gummi vs Red Gummi by default; the lobby lets each seat pick
any of the nineteen, and same-color picks are refused by `legal()` of the
*lobby* state, not by the game. State: 42 cells + side to move + the drop
list. Hash: cells + side.

NPC: all personas use a one-ply lookahead (win now, else block a win, else
prefer center columns), which is enough to be a fair opponent and which is
what makes Gummi Drop the *tutorial* table — it is where the yard scene (§7)
sits you first. Munchlax's persona adds his capture bias's cousin: he
always takes an immediate three-in-a-row over a block.

### 4.3 Concentration

Memory pairs. Two to four seats; a 4×4 board (8 pairs) for two, 6×4 (12
pairs) for three or four. Cards are Pokémon portraits: the pair set is
`pick`ed from the party's rosters plus the doc 20 cast with the table seed
(so every client shuffles identically — bucket 1), rendered through
`PortraitLoaderService.getTraitsForVariant` → `buildImageUrl` (the partner-
select dialog's path). A turn is two flips; a match keeps the turn and
scores; the game ends when all pairs are found; most pairs wins, ties are
draws. **The flipped-face cards are in the state** (a card is `{ portrait,
faceUp, matched }`), which is the one place this game differs from the other
two: the *reveal* is a state transition, so a spectator sees exactly what the
players see and a resync mid-turn is correct.

NPC: Munchlax remembers every card he has seen and plays perfectly, because
of course he does — the joke is that the one game he is unbeatable at is the
one about remembering, in a game about remembering. Other personas forget
each seen card with probability `BALANCE.yardMemoryForget[persona]`.

### 4.4 Personas

```ts
// shared/config/yard-personas.ts
export interface YardPersona {
  id: 'munchlax' | 'alakazam' | 'persian' | 'kecleon' | 'chansey';
  npcId: string;                 // dex id for the seat's sprite/portrait
  keyBase: string;               // story.yard.<id>.*  (greet, win, lose, draw, taunt, tell)
  /** Which games this persona will sit at; the lobby's NPC picker filters on it. */
  games: readonly MinigameId[];
}
```

The lobby's NPC picker offers the personas whose `games` include the table's
game, Munchlax always first. Each persona has six line families, keyed and
localized in all three packs, and doc 20 §5's chatter can reference the
player's record ("You beat Munchlax at chess. He has told *everyone*.").

### 4.5 Backlog (not launch)

One line each; each fits the contract without changes unless noted.

- **Bidoof Dam** — co-op: seats place logs on a river grid before the
  seeded flood; shared score, all win or all lose. First co-op table.
- **Kecleon's Haggle** — two-seat bluffing game over a hidden seeded price;
  Kecleon's persona is the house. Needs a hidden-information extension to
  the contract (per-seat views of `S`), noted here so nobody assumes it.
- **Sliding puzzle** — solo or race; a seeded scramble of a 4×4 portrait.
- **Checkers** — trivial once chess exists; reuses the board grid and
  piece-set idea.
- **Dodgeball** — played *on the dungeon grid* in the dojo arena (doc 25):
  throw-only rules, no HP. The one table that is a scene, not a dialog.
- **Wobbuffet's Who-am-I** — the quiz tent's game: twenty questions about a
  seeded species; Wobbuffet only asks, never answers (doc 20 §4).

---

## §5 Rewards and records

Doc 19 §5.1 decides this and it is restated as numbers:

| Key (`balance.config.ts`) | Default | Meaning |
|---|---|---|
| `yardTicketsPerWin` | 3 | tickets for a win, any table, any opponent |
| `yardTicketsPerDraw` | 1 | |
| — (no key) | 0 | a loss earns nothing: `recordYardResult` pays only a win or a draw (`shared/lib/minigames/yard-tickets.ts:108-113`); `yardTicketsPerLoss` was never built |
| `yardTicketCapPerDay` | 12 | per **day key** (doc 21 §4; `DayCycleService` when M-F lands, local key otherwise) |
| `yardLeaveGraceMs` | 20 000 | §3.3 |
| `yardTableSweepMs` | 2 000 | §3.3 — the host's seat sweep, the clock the grace is measured on |
| `yardHashEvery` | 8 | §3.3 — the proposal said 4; 8 shipped and was kept (owner, 2026-09-28) |
| `yardAlakazamDepth` | 3 | §4.1 — plies Alakazam searches |
| `yardAlakazamNodeCap` | 8 000 | §4.1 — the search's node ceiling (proposed as `yardAiNodeCap`, 60 000) |
| `yardMunchlaxCaptureBias` | 0.75 | §4.1 |

_(corrected 2026-10-12: the table now carries the shipped values from the
Play Yard block of `shared/config/balance.config.ts:2229-2292` —
`yardTicketsPerWin: 3` (`:2236`), `yardTicketsPerDraw: 1` (`:2238`),
`yardTicketCapPerDay: 12` (`:2245`), `yardLeaveGraceMs` (`:2258`),
`yardHashEvery` (`:2263`), `yardTableSweepMs` (`:2268`), `yardAlakazamDepth`
(`:2279`), `yardAlakazamNodeCap: 8_000` (`:2286`) and
`yardMunchlaxCaptureBias: 0.75` (`:2292`). It used to say 2 per win, 1 per
loss, a cap of 10, `yardAiNodeCap` 60 000 and a bias of 0.7.)_

**Identical against NPCs and against peers.** That is the rule that makes
MP-1 hold without a server: a P2P result cannot earn more than a solo one,
so a claimed result is worth exactly what an honest solo game is worth, and
the daily cap bounds even that. Tickets are written locally when
`terminal()` fires on *your* client for a game *you* were seated at — the
`ended` event is what everyone sees, but the ticket write reads your own
seat's result in your own state.

**The prize wall** is Munchlax's second dialog tab: furniture tables for the
home (doc 22 §5's `table:` items — the chess table costs 30 tickets), four
prize-only pieces nothing else awards (doc 43 §1.3: the Bidoof plaque, the
fish mount, the stone lantern and the punching bag, 12 to 24 tickets), and
quick-chat phrases (doc 23's "Good game" family, 6 to 9 tickets each).
Prices are a `yard-prizes.ts` config table, and every prize is cosmetic.
There are no titles: nothing in the game grants, stores or shows one, and
the owner took them off the wall (2026-11-18) rather than list them as not
on sale. **Nothing here
gates progression**, and the Charter page says so under the yard's row.

**Records** live in `pmdTownRecords.yard` (doc 19 §8): per game, per
opponent class (`npc` / `peer`), wins / losses / draws, best win streak,
and the persona-specific counters the lines read ("beaten Munchlax at chess
×N"). Records are your own; a peer's claim of *their* record is rendered on
their player card as "claimed" and never copied into yours. **There is no
ranked mode, no ladder, no leaderboard** — a P2P result cannot be verified
and this document does not pretend one can (doc 19 §5.1).

**Offline face** (doc 19 §7): every table plays against an NPC at the same
ticket rate; the lobby's seat list shows the persona picker where a peer
would be, and nothing is grayed.

---

## §6 UI

One `TableDialogComponent` (`features/town/ui/dialog/table-dialog/`) in
`PmdDialogFrameComponent` chrome — no new panel styling, per `CLAUDE.md` —
hosting the game's view component in its body slot. It has two states:

**Lobby** — the header slot shows the table name and the prop; the body lists
seats (team name + leader sprite, or the NPC picker for an empty seat), a
Ready toggle per human seat, the spectator count, the game's options (Gummi
color, board size, the clock toggle — off by default, §8), and the opener's
Start. Joining as a spectator shows the same panel read-only with "watching"
in the title. Party members who are not at the table see nothing; the table
is only ever entered through its prop.

**Game** — the body is the game's view. All three launch games share a
`BoardGridComponent`: a CSS grid with `role="grid"`, one `role="gridcell"`
button per cell, `aria-label` per cell ("e4, Bidoof pawn, white"), and a
roving tabindex. Selecting a piece marks legal destinations with **a shape
and a label**, not a color alone (a small ring glyph plus `aria-describedby`
"legal move"). The footer slot holds the move list (chess: algebraic; Gummi
Drop: column list; Concentration: pairs found), Resign, Offer draw (chess
only), and Leave. The dialog announces every state change (§8).

**Input worlds** (all three first-class, `CLAUDE.md`):

- *Keyboard* — arrows move the cell cursor, Enter/Space selects and then
  places, Escape clears a selection, `R` resigns with a confirm.
- *Gamepad* — `LibGamepadService` actions registered with the overlay-prefix
  convention (`PAD_ACTIONS` in `hub-menu.component.ts:28`): `yard.up/down/
  left/right/confirm/back`; D-pad moves, A selects, B clears/backs out.
- *Touch* — tap a piece, tap a destination; cells are at least 44 px at the
  portrait dialog zoom (`--ui-magnification` floors at 1.3,
  `MIN_UI_MAGNIFICATION` in `shared/config/ui-scale.config.ts`), which a 8×8
  board fits inside a 390 px portrait width at `calc(96dvw * var(--ui-dialog-zoom-inv))`
  (`pmd-dialog-frame.component.ts:73-75`). Drag is not used; tap-tap is the
  only gesture, so there is nothing for 2.5.7 to require an alternative for.

**Motion** — piece moves animate with a 120 ms transform, Concentration flips
with a 200 ms rotate; both honor the app-level reduced-motion opt-out
(`--ui-motion-shift`, `styles.scss:135-141`) by collapsing to an instant
swap. Every animation is decoration over a state that is already rendered.

The e2e hook is one line in `HUB_STATION_DIALOGS`
(`test-api.service.ts:29`): `yard: TableDialogComponent`, plus a
`__pmdTestApi.openTable(propId)` that resolves the prop and opens it.

---

## §7 Story integration

- **`square.yard` scene** (`features/town/scenes/hub-world/yard-opening-cutscene.ts`,
  written against `runStoryScene()` and `CutsceneStage` — doc 14 §8's rule):
  Munchlax leads the player behind his post; the overgrown props "remember"
  themselves in a stripe wipe (`CutsceneDirector.stripeWipe`); the Bidoof
  gang is already sitting at the Gummi Drop table arguing about whose turn it
  is (it is nobody's turn; the board is empty); Munchlax insists on a game.
  The scene ends on the tutorial Gummi Drop against Munchlax, opened through
  the real table so the first game is the real system. Keys:
  `story.square.yard.open.1-9`, `story.square.yard.gang.1-3`.
- **The RPS streak key** stays exactly as doc 21 §4 and ticket #155
  specify. This document adds only the *consumer* of `yard-key`, and the
  Charter row that names it.
- **Cast at tables** — each persona's `greet/win/lose/draw/taunt/tell`
  families (§4.4), plus doc 20 §5 chatter entries filtered on
  `pmdTownRecords.yard` counters (a `requires.record` clause is a one-line
  extension of `ChatterDef.requires`, noted for M-I).
- **Board notice** — `story.square.yard.notice` on the day it opens; a
  second, `story.square.yard.notice-rematch`, the day after your first win
  against Munchlax ("REMATCH. — M. (Munchlax). (It's Munchlax.)").
- **Threads may re-anchor the yard** by editing its `unlock` in
  `town-features.ts`; nothing in this document reads a spine beat.

All new strings are `story.yard.*` / `story.square.yard.*` keys in
`public/i18n/{en,es,ja}.json`; `validate-story-keys` must read the persona
`keyBase` values (doc 20 §9's scanner gap applies here too — the personas
build keys from config, so the validator reads `yard-personas.ts` the same
way it will read `hub-chatter.ts`).

---

## §8 Accessibility (WCAG 2.2 AA)

- **No time pressure by default (2.2.1).** Every table ships with the clock
  off. A clock is an opt-in lobby option, adjustable from 1 to 30 minutes
  per side, announced before the game starts, and pausable by either seat
  once per game. An NPC never enables a clock.
- **Grid semantics.** `role="grid"` / `gridcell`, roving tabindex, arrow
  navigation, per-cell labels that name square, piece and side.
- **Announcements.** A `role="status"` live region reads every move ("Bidoof
  knight to f3"), captures, check, draw offers, seat changes, and the result;
  the move list is the persistent, readable history so a missed announcement
  costs nothing.
- **Sides by color, shape and text.** Each side has a color, a distinct
  outline shape, and a text side name; the selected cell and legal
  destinations use a ring glyph plus text, never color alone (1.4.1).
- **Focus management.** On turn change, focus moves to the mover's last
  piece cell for the side now to move, or stays put for the waiting side;
  focus never jumps on an opponent's move mid-navigation.
- **Touch targets** ≥ 44 px (2.5.8) at every supported viewport; tap-tap
  only (2.5.7 needs no alternative).
- **Reduced motion** honored (§6); no information is carried by animation.
- **Contrast** for piece outlines and labels over the board palette is
  checked against the hub tokens (`--pmd-gold`, `--hud-panel-*`) in the same
  contrast gate ngx-ui uses.

---

## §9 Tests

- **Reducer determinism** — for each game, a spec drives the same seed and
  move list through `init/apply` twice and asserts equal `hash()`; and
  through `apply` on a `tblSnap`-round-tripped state to prove
  serialisability.
- **Chess rules** — a perft-lite spec over four known positions (start,
  Kiwipete, an en-passant position, a promotion position) asserting node
  counts at depth 1–3 against published values; separate cases for each
  draw rule, castling legality and stalemate. This is the spec that decides
  whether chess ships.
- **AI legality** — every persona's `ai()` returns a member of `legal()` on
  1 000 seeded random positions per game, within the node cap.
- **Two-peer table sim** — the `floor-sim.spec.ts` idiom: two in-memory
  `SeqTable`s and one host, intents in interleaved order, asserting
  identical event logs and hashes; a spectator instance asserting it sees
  the same log.
- **Snapshot resync** — drop an event on one peer, assert the gap triggers a
  `tblSnap` request and that applying it converges the hash.
- **Rewards** — tickets per result, the daily cap across a day-key change,
  and the same numbers for `npc` and `peer` opponent classes.
- **Unlock** — the `yard` gate against a fresh save, a save with `yard-key`,
  a save with five acorns, and a v1 save that had the yard open when the
  anchor moves (grandfathering, doc 19 §10).
- **e2e** (deploy-time only, never in an automated job): open the yard prop, play
  a Gummi Drop against Munchlax by keyboard only, then by the virtual pad
  under `hasTouch: true, isMobile: true`, and assert the result announcement
  text.

## Definition of done

- [x] `MinigameDef` contract + ~~`MINIGAMES`~~ **`YARD_GAMES`** registry; three launch games implemented as pure modules with `hash()` — shipped (`shared/lib/minigames/minigame-def.ts`, `yard-games.ts`, `chess/`, `gummi-drop.ts`, `concentration.ts`)
- [x] `SeqTable` + `TableSessionService` (the proposal called it `TableSyncService`) + six `tbl*` actions in `PartySessionService`; host migration, snapshot, hash cadence — shipped (`seq-table.ts`, `table-session.service.ts`, `table-sim.spec.ts`)
- [ ] `TableProp` in the yard scene; `PresenceLocation` `'yard'`
- [x] Home furniture `table:` hook consumed (doc 22) — shipped 2026-09-28. A `table` row implies the `play` walk-up verb (`interactVerbOf`, `features/home/lib/home-interact.ts`), so the prize wall's `chess_table`, `card_table` and `gummi_table` answer the same `[E]` walk-up pass as a chair, and `plot.scene.ts`'s one dispatcher opens the yard's own `TableDialogComponent` straight into that game. The table id is `home:<plotKey>:<instanceId>` (`homeTableOpening`): solo it is a game against the townsfolk like the yard's, and a live visitor computes the owner's id and sits at the host's board (visitor-allowed: the table pays whoever sat down, from their own save). Specs: `home-interact.spec.ts` ("home game tables"), `table-dialog/home-table.spec.ts` (each table opens its game's lobby), `table-session.service.spec.ts` ("an owner and a visitor at the same home table sit at one board"). Until this, `table:` had no reader and the tables were decor
- [x] `TableDialogComponent` with lobby + game states, `BoardGridComponent`, all three input worlds — shipped
- [x] Five personas with six line families each, keyed in en/es/ja; validator reads `yard-personas.ts` — shipped (`validate-story-keys.ts` reads the `keyBase` values out of that file)
- [x] Tickets, cap, `pmdTownRecords.yard`; identical NPC/peer rates — shipped (`yard-tickets.ts`, `SaveService.recordYardTable`)
- [x] Prize wall — tables and phrases shipped 2026-09-28; the four prize-only pieces 2026-11-18. It is the table dialog's Prizes tab (`table-dialog/yard-prize-wall.component.ts`), paying through one `mutateTownRecords` + `claimYardPrize` (`features/town/services/yard-prize.service.ts`), prices in `yard-prizes.ts`. Furniture goes through `ItemGrantService` to the bag or storeroom: the tables `chess_table`, `card_table` (Concentration) and `gummi_table`, and the pieces `bidoof_plaque`, `fish_mount`, `lantern_stone` and `punching_bag` (doc 43 §1.3's unawarded rows). Phrases go into `pmdTownRecords.quickChatUnlocked` via `TownRecordsService.addQuickChatUnlocks` (`social.good-game`, `social.your-move`, `social.rematch`). The two titles that were listed and never on sale were dropped by the owner on 2026-11-18, and with them the wall's "not on sale yet" state, so every row is a thing it can hand over. The 2026-09-28 audit found this line ticked with only the config table and an uncalled `claimYardPrize` behind it
- [x] `square.yard` scene, Charter row, board notices — shipped (`yard-opening-cutscene.ts:42,89`; Charter row `town-features.ts:128`; notice `board-notices.ts:51`)
- [x] Every §9 spec green; `combat-replay.golden.spec.ts` untouched and green — the golden fixture is unchanged by the whole Play Yard line of work
- [ ] WCAG 2.2 AA per §8

---

## Ticket decomposition

**T4 — Play Yard & tables** (doc 19 §9). One L ticket, or two if the job queue
prefers M-sized work: **T4a** contract + `SeqTable` + Gummi Drop + lobby
dialog; **T4b** chess + Concentration + personas + prize wall + the
`square.yard` scene. T4b depends on T4a's run.

- **App:** `pmd-online`. **Depends on:** T0 (the Charter row, `pmdTownRecords`,
  the Gate evaluator). **Shares** `features/multiplayer/services/**` with T1 (chat adds
  its own action in the same `joinParty()` block) — declare it as a touch so
  the two serialize rather than merge-conflict; whichever lands second
  rebases one hunk.
- **Touches:** `src/app/shared/lib/minigames/**`,
  `src/app/features/multiplayer/lib/seq-table.ts`,
  `src/app/shared/config/{minigame-registry,yard-props,yard-personas,yard-prizes}.ts`,
  `src/app/features/town/ui/dialog/table-dialog/**`,
  `src/app/features/multiplayer/services/**`,
  `src/app/features/town/scenes/hub-world/yard-opening-cutscene.ts`,
  `src/app/shared/config/balance.config.ts`,
  `apps/pmd-online/public/i18n/**`.
- **Does not touch:** `floor-state.ts`, `floor-host.ts`, `floor-sync.service.ts`
  (§3.1 — the golden guards those; `SeqTable` is a sibling, not a refactor).
- **Acceptance criteria:**
  - Gummi Drop and chess playable end to end from the yard prop against an
    NPC, keyboard-only and pad-only; Concentration at three seats with two
    NPCs.
  - Two in-memory peers converge on identical hashes for every launch game
    (§9 sim); chess perft-lite matches published counts at depth 3.
  - Tickets honor `yardTicketCapPerDay` across a day-key change; NPC and
    peer rates identical.
  - Every string an i18n key in all three locales; `pnpm run
    validate:story-keys` reads the persona `keyBase` values.
  - `pnpm exec eslint .`, `tsc --noEmit -p tsconfig.app.json`, `pnpm run
    test`, `pnpm run validate:story-keys` green. Skip Playwright (automated job).
  - Report `git status --porcelain` in the handoff.

**Doc 25's sparring lobby depends on this ticket's `SeqTable` and
`TableDialogComponent` lobby state** (seats, Ready, spectators, Start) — the
dojo reuses the lobby and replaces the game view with the arena scene
handoff. T5b should be dispatched after T4a's run, never in parallel with it.

---

# §10 The Stadium — a rhythm floor

_Added 2026-09-20. Not a table game: the Stadium does not use the `MinigameDef`
contract above, and §10.3 says why._

**The owner's ask, verbatim:** *"add a rhythm game - stadium rave song,
colored ceiling spotlights moving and dancing pokemon using their dancing
animations. Talking to the star dancer will allow you to jump into your own
game (it should also be multiplayer compatible, players in the hub since they
are invited, can join mid dance. you make money based off how well you do.
people who jump in start from 0 and will likely lose to the existing player
which is fine since its just a game for giving money and having fun with
rhythms. use arrow keys, wasd, or controller to play up/down/left/right arrows
move from the top of the screen to the bottom where one has to time the key
press when it passes over (like guitar hero)."*

---

## §10.1 Why this is not a `MinigameDef`

Everything in §2 is turn-based: `legal()` enumerates the moves, `apply()`
advances a state, and **rule 4 forbids a clock in the state at all**. A rhythm
game is nothing but a clock. There is no legal-move list — every lane is
pressable at every instant — and the thing being validated is not *what* you
did but *when*.

So the Stadium takes the other shape the app already has for a real-time
minigame: **`FishingMachine`'s.** A pure, time-stepped machine that the caller
feeds absolute timestamps into, with the rendering and the audio outside it.
That gets the same two properties §2 was protecting — a spec can simulate a
154-second song in microseconds, and two clients fed the same input log agree
exactly — without pretending a song is a board.

| | table game (§2) | the Stadium (§10) |
|---|---|---|
| shape | `MinigameDef<S, M>` | `RhythmMachine` (à la `FishingMachine`) |
| time | forbidden in state | *is* the state |
| validator | `legal()` | the judgment windows |
| convergence | one ordered move log, hashed | not required — every run is independent (§10.6) |

Files:

```
features/rhythm/config/rhythm.config.ts              windows, payout ladder, cast, light rig
features/rhythm/lib/beatmap.ts      the chart format + parser
features/rhythm/lib/rhythm-machine.ts   judgment, combo, the highway
features/rhythm/lib/rhythm-scoring.ts   score, accuracy, grade, payout
features/rhythm/lib/rhythm-input.ts     keys/WASD/pad -> lane edges
features/rhythm/services/rhythm.service.ts      the clock, the chart fetch, the payout
features/rhythm/ui/…         the note highway (DOM)
features/rhythm/scenes/club.scene.ts + club-stage.ts  the room
public/beatmaps/stadium-rave.json           the chart, as data
scripts/rhythm-chart/build_chart.py         the chart generator, format v2 (doc 72)
```

---

## §10.2 The beat map format (v1)

> **Superseded on 2026-11-04 by format v2, [doc 72](72-rhythm-charts.md)**
> (`scripts/rhythm-chart/build_chart.py`, librosa). `parseBeatmap` still
> reads this v1 shape; nothing ships in it any more.

A chart is **data**, fetched from `public/beatmaps/<id>.json`. The file name is
the chart id and nothing else names it.

```json
{
  "version": 1,
  "id": "stadium-rave",
  "track": "custom/stadium-rave",
  "title": "Stadium Rave",
  "titleKey": "story.rhythm.chart.stadiumRave",
  "bpm": 125.0268, "beatSec": 0.479897, "offsetSec": 0.337,
  "lanes": ["down", "left", "right", "up"],
  "durationSec": 154.36, "playableSec": 60,
  "noteCount": 323,
  "generator": "scripts/beatmap.py (spectral flux, measured continuous beat grid)",
  "analysis": { "sourceSha256": "…", "params": { … }, "grid": { … }, "residuals": { … } },
  "notes": [{ "t": 0.337, "lane": "down", "strength": 0.3841 }]
}
```

**Load-bearing:** `track` (a `MusicService` id, `<game>/<slug>`), `durationSec`,
and `notes[]` with `t` (**seconds from the first sample of the audio file**,
not from the first note) and `lane`.

**Optional, informational:** everything else. `strength` (normalized onset
strength, 0..1) draws a louder note brighter and is *never* read by scoring —
`beatmap.spec.ts` holds the parser to playing correctly without any of it.

Seconds on the wire because the analysis and `HTMLAudioElement.currentTime`
both work in seconds; `parseBeatmap` converts once, and everything downstream
is integer milliseconds.

`parseBeatmap` is **total over rows**: a row with an unknown lane, a NaN time
or a negative time is dropped, the rest of the chart plays. It throws only
when there is no playable chart at all. That is the same "a row this build
does not know is dropped on receive" discipline as the emote wire — a chart is
a file somebody can regenerate, and half a chart beats a crash.

**Regenerating a chart must stay a data change.** If the generator ever needs
the game to learn a new field, the field is wrong. `scripts/beatmap.py`
produces this file from the mp3 on a beat grid it measures (tempo and phase
fitted in continuous time over the whole song, with per-section residuals as
the evidence that one grid fits); see `scripts/README-beatmap.md` for the
measured numbers, the explicit grid override, and the click-over-audio
audition. (Until 2026-10-04 it charted a 3:2 alias of the song at 83 BPM,
~21 ms early; the song is 125.03 BPM.)

---

## §10.3 Judgment, scoring, payout

`rhythm-scoring.ts` is a pile of pure functions over a tally; `rhythm-machine.ts`
produces the tally. The split is because the two fail differently: a timing bug
shows up as "it felt off", a payout bug shows up as free money, and only one of
them can be caught by reading numbers.

**Windows** (absolute error, ms): perfect ≤ 45, great ≤ 90, good ≤ 140, and a
note is retired as a **miss** once `t + 185` has passed. Deliberately more
forgiving than a dedicated rhythm game (±25 ms): this is a money station in a
dungeon crawler, played on a browser audio clock, possibly over Bluetooth.

**A press with no note inside the miss window is a `stray`, not a miss.** It is
tallied, it never breaks the combo, and it never appears in the live region. A
player drumming between notes is enjoying themselves, not failing.

**Score** = judgment base (300/200/100) × a combo multiplier that steps
1 → 1.25 → 1.5 → 1.75 → 2 at combos 10/25/50/100.

**Money does NOT use the score.** It is per judgment — 3/2/1 Poké for
perfect/great/good — plus a flat 150 for dropping nothing, capped at 2,000. A
multiplier on money is how a rhythm station out-earns a dungeon floor; a flat
full-combo bonus cannot be farmed by joining for the last bar. A flawless
one-minute run of Stadium Rave's 135 notes pays **555**, which sits between a
pearl (140) and a big pearl (700) — `rhythm-scoring.spec.ts` asserts that
number, so moving it is a decision rather than an accident. (It was 885 over
245 notes before the run was capped at a minute, and 444 over 98 before the
chart was regenerated on the measured 125 BPM grid; the RATE did not move.)

---

## §10.3a The length of a run (2026-09-20)

The owner's first playtest: *"the song that plays when dancing, it should only
be 1 minute rhythm game for now. Currently it just keeps going forever."*

Two things were checked, because "forever" can mean two different bugs.

1. **Is there an end condition?** Yes, and it works: `RhythmMachine.finished`
   is true once `lastNote + missWindow + tailMs` has passed, the service's
   frame loop tests it every frame, and `settle()` stops the music. Verified
   end to end with a headless run: the results panel appears and the
   non-looping track is paused and replaced by the club's own looping
   ambience.
2. **How long is it?** 151 seconds. The shipped chart is the whole 154s track,
   so the run ended two and a half minutes in, which reads as never.

So the fix is LENGTH, and it is deliberately **data**, not logic:

- `RHYTHM.runCapMs` (60,000) is the ceiling on every run.
- A chart may declare its own, shorter window as `playableSec`. Stadium Rave
  says `60`. It cannot ask for MORE than the cap, so "one minute for now"
  holds whatever lands in `public/beatmaps/`.
- `clipBeatmap(chart, cap)` drops every note past the window **before**
  `RhythmMachine` is constructed. That is the whole reason it is a clip and
  not a stop condition: a machine that simply halted at 60s would still be
  holding 147 pending notes, every one of which lands in the tally as a miss —
  no full combo, wrecked accuracy, a D for a flawless minute. Clipping the
  data keeps the tally, the accuracy, the bonus and the payout all talking
  about the same sixty seconds.
- Lengthening the game later is one config number. The generator writes every
  note regardless (`--playable-seconds` only sets the metadata), so no
  regeneration — and no mp3 — is needed to raise it.

A run is therefore: 2.6 s count-in + the first 135 notes (0.34 s … 59.84 s) +
the miss window + a 1.5 s tail ≈ **64 s of wall clock**, and the overlay now
carries a progress bar and a seconds-left readout so a player can see it.

**Accuracy** is weighted (1 / 0.75 / 0.4, misses count against) over the notes
the player was *present for*, and grades at S ≥ 95%, A ≥ 88%, B ≥ 78%,
C ≥ 65%, D below.

---

## §10.4 The room

`ClubScene` (`features/rhythm/scenes/`). A one-screen painted interior — one camera,
zoom 1, no scrolling — **that you walk around in** (see §10.4c). It shipped
without an avatar at all, on the reasoning that a walkable club would need a
map, a collision layer and an exit zone, i.e. the whole of `DistrictScene`,
for a room whose entire content is one conversation. The room outgrew that in
the same week. If the Stadium ever grows a *second* room it should become a
`DistrictDescriptor` rather than grow a second copy of that apparatus; one
room did not need to.

**No new art.** The lights are four additive triangles redrawn per frame
(`spotlightCone` + `spotlightAngleDeg`, a triangle wave so the sweep has the
constant angular speed a real moving head has). The room is three rectangles.
The dancers are ordinary manifest sprites playing the **`dance` emote's own
animation chain** — `Dance → Twirl → Rotate → Idle` — which is exactly how the
emote wheel already makes a Pokémon dance, and which degrades on its own for a
species whose sheet has no `Dance` (it spins). The star is **Bellossom**: one
of the few species in the sample whose sheet has a real `Dance`, which is the
whole reason she has the job.

The club's ambience **is** the chart's track, looping. Starting a run stops it
and replays the file from the top, un-looped, because the chart's timings are
measured from the first sample. When the run settles, the room gets its
ambience back immediately — on `results`, not on `idle`, because the results
panel used to sit over a silent club.

### The second pass (2026-09-20) — the room the owner asked for

*"The dance room leaves a lot to be desired. needs much more special
effects/lighting, changing rgb tiled flooring, maybe reflections, more pokemon,
scenery, a bar with stools, you can drink dream juice."*

Everything below is still primitives and existing sheets. What is on screen:

| ask | what it is |
|---|---|
| more lighting | six sweeping cones (was four), each with a lamp body on the truss, all swelling on the beat |
| special effects | a disco ball, fourteen tweened speckle dots, an additive haze, a drifting spark emitter, pumping speaker drivers, a spinning record |
| RGB tiled floor | 60 `Rectangle` tiles in a perspective trapezoid, rotating through a 64-step hue ring (`floorTiles` / `hueRing` / `floorRingStep`) |
| reflections | a flipped, squashed, dimmed copy of every dancer on the polished floor, frame-synced from the original sprite rather than animated twice |
| more Pokémon | fifteen, from ten sheets — see below |
| scenery | a DJ booth, two speaker stacks, a raised plinth, wall ribs, two breathing neon strips, a back wall of 22 silhouettes |
| a bar with stools | a counter, a lit back shelf of bottles, three stools, a Shuckle behind it |

**Fifteen Pokémon for ten sheets.** The honest cost of a body on this floor is
a sprite sheet, not a draw call, and `PokemonLoaderService.loadPokemon`
memoizes per species + animation set. So `CLUB_CAST.crowd` repeats three
species: a second Plusle is a second `PMDAnimationDriver` over a manager that
is already loaded. Dropping `Walk` from `CLUB_DANCER_ANIMATIONS` (nothing walks
in this room) paid for most of the three new species.

**What it costs, measured** (headless Chromium on SwiftShader — software
rasterization — 1600x900, `__pmdTestApi.frameStats()`, 2026-09-20):

| scene | median fps |
|---|---|
| the square / Guild Grounds | 25-28 |
| the club, everything on | 14 |
| the club with floor, haze, cast and five of six cones removed | 16-18 |

Read the bottom row before optimizing anything in here: **an empty club still
measures 16-18.** The gap to a district is not the content — a district is a
tilemap (one textured quad) and this room is *painted*, so a software
rasterizer shades every pixel of it. Everything the second pass added costs
about 4 fps of 18 in that renderer, which is fill a real GPU does not notice.
Bisected: the six cones cost ~0 (one cone measures the same as six), the
fifteen Pokémon ~1, floor + haze ~3, the wall gradient ~2.

Two changes were still made on the strength of it, because both were free: the
RGB floor is **one `Graphics`** rather than sixty `Rectangle`s (Phaser Shapes
are not batched — that was 59 needless draw calls a frame), and the haze is a
380 px band on the horizon rather than a full-screen additive wash (1.7 M fewer
blended pixels a frame). Per frame the scene now does six `Graphics.clear()`
plus one triangle each, one texture/frame compare per reflection (~10), and one
integer compare for the floor; the floor's geometry is rebuilt only when the
hue ring turns (~8 times a second). Everything else that moves is a tween or
the particle emitter.

---

## §10.4b The bar, and what "dream juice" turned out to be

**It did not exist.** There is a `juice` anchor on the north map whose painted
owner is a Shuckle (`Juice_Owner`), and Shuckle is the series' juice-maker —
but no item, station or string in the game had ever been called "dream juice".
So it is new, and deliberately modest: `dream_juice` in `item-registry.ts`, a
`drink` that refills 50 belly, 80 Poké, `Bottle_Purple.None` (HEAD-checked
against the CDN), `shopWeight: 0` and no floor loot. **Kecleon never stocks it
and no floor drops it** — it is bought at the bar or not at all, which is the
only reason to walk over there. The keeper is a Shuckle, for the anchor.

Buying it is the Kecleon idiom, in the Kecleon order: room in the bag first
(so nobody is charged for a drink with nowhere to go), then `spendMoney`
(the atomic one, so a player who is short is never handed the bottle), then
`addToBag` — with a refund if the last step somehow fails.

**Walking up to the bar.** Originally there was nobody here to walk, so the
two targets shared one floating `[E]` prompt and left/right cycled which of
them was *lit*. §10.4c replaced that with the real thing: you walk to the
counter and the prompt lights because you are standing at it.

---

## §10.4c You walk in here (2026-09-20)

*"I can't see myself moving around the room at all. Not sure if its a
rendering / zindex issue."* — owner, on the room above.

It was neither. There was no avatar: §10.4 says so, and the selector in
§10.4b exists because of it. The reasoning had simply expired — a bar with
three stools, a DJ, a plinth, speaker stacks and fifteen Pokémon is a room you
expect to stand in, and a bar you cannot walk to is strange.

**What it needed was the district IDIOM, not the district CODE.**

| piece | what the club uses | why not more |
|---|---|---|
| the walker | `HubWorldPlayer` on the real leader, `CLUB_PLAYER_ANIMATIONS`, accessories bound through `AppearanceService` | the same class every district builds: analog/octant facing, the stick's 0.15 deadzone, WASD, arrows, SHIFT-run and the touch pad's impersonated stick all come with it. A second walker would be a second set of those bugs |
| movement feel | the hub's, exactly — `padVector`, not the dungeon's 8-way snap | the club is a room, not a grid |
| interaction | `nearestWithin(BALANCE.walkUpPromptRadiusPx × 3)`, one moving `[E]`/`[Ⓧ]` label | the districts' knob; ×3 because this room draws at sprite scale 3 under zoom 1 where a district draws at scale 1 under zoom 3, so world pixels are three times as big |
| depth | `sortClubActor` → `districtActorDepth(feet)` | see below |
| bounds | a world-bounds rectangle (`CLUB_WALK` → `clubWalkBounds`) plus **one** static collider | see below |
| camera | none — no follow, no bounds, no lerp | the room is one screen |
| presence / ghosts | `location: 'club'` + `PeerGhostLayer`, and the wardrobe on the wire | built 2026-09-21/22 — see §10.6, which used to say this row was empty |
| exit zones | none | one screen: you leave by the steps at the front-left, not by walking off an edge |

**Depth: one band, feet-sorted.** Every body standing on this floor — the
crowd, the two on the stools, the star, the DJ and the player — is y-sorted
into the districts' single actor band (`DISTRICT_DEPTHS.actor`), continuous
and derived from where the sprite *touches the ground*. Fixed depths per role,
which is what the room shipped with, cannot express "in front of" at all: they
give the same answer from every side, so the walker would draw over a dancer
they are standing behind. This is **not** the dungeon's convention (mons at
10, effects at 10.5/9.5) — that is a grid scene's rule for a different
problem. Two bodies stay on fixed depths because they are not on the floor:
the barkeep (behind his own counter, permanently) and nothing else. The
overhead layers moved from 20/22/24/30 up to 40/42/44/50 to clear the band —
a cone at 20 would be light drawn *under* the dancers it lights.

**Bounds: one box and one collider.** `CLUB_WALK` is a rectangle in sprite
coordinates, and it is chosen so that three of the four things you must not
walk into need no collision at all: the DJ booth ends at y=660, the star's
plinth at y=710 and the back wall above both, while the box starts at y=716
(just under the dance floor's back edge). The fourth — the bar counter —
hangs down *into* the floor band, so it is the one static collider the room
owns (`buildColliders`, the districts' own helper). The stools are
deliberately not solid, for the same reason a district's townsfolk are not:
you walk past them and the feet-sort makes that read correctly.

**Leaving, and why Ⓑ stopped doing it.** Esc still leaves. The pad's Ⓑ does
not, and must not: `HubWorldPlayer` reads Ⓑ as RUN in every walkable room, so
a club that also left on Ⓑ would eject anybody who tried to run across it.
The way out is instead a third walk-up target — a lit doorway at the
front-left — so Ⓧ on a pad and a tap on touch both leave, and the pad borrows
no key from the walker. Ⓐ stays the walker's flourish and Ⓧ alone is
interact, which is exactly what a district station takes.

### §10.4c-i Hold-to-zoom, on the beat

*"while you hold the 'Z' key or controller / mobile zoom, it smoothly and
quickly zooms into your player sprite pokemon, letting go of 'Z' or equivalent
would zoom back out to normal. it would be fun to press Z to the beat in the
room and it looks like camera zooming in smoothly."* — owner, same playtest.

Hold **Z**, or either **shoulder trigger** on a pad — which is what the touch
deck's existing L and R pills already send, so mobile gets it with no new
affordance — and the camera closes on your own sprite; let go and it opens
back out. `CLUB_ZOOM` is the whole tuning surface: `max: 1.6`, `rateHz: 14`.

**It is an exponential approach, not a tween, and that is the design.** The
ask is rhythmic: it is meant to be *tapped* on the beat, so what matters is
what repeated fast presses feel like, not what one slow press looks like. A
tween has a start, an end and a queue — tap it twice inside its own duration
and the second press either restarts it (a visible snap back to the
beginning) or waits for the first (mush at 140 BPM). `approachZoom` has no
state beyond the current zoom: a release mid-way-in simply reverses from
wherever it reached, and no number of presses can build a backlog. It is also
frame-rate independent, which this room *needs* — it renders at ~12 fps under
a software rasterizer, and a zoom five times slower there would be a different
feature. At 14 Hz the camera covers ~90% of the distance in 165 ms, so a
tap-and-release fits inside one 480 ms beat: each half gets 240 ms and
covers ~97% of the way.

**Three deliberate refusals**, each of which is the alternative to letting it
half-work:

1. **Suppressed while a run is up.** The note highway is DOM drawn *over* the
   canvas, so it cannot zoom with the camera; a zoom mid-run would slide the
   room out from under a highway nailed to the screen and the two would
   visibly disagree about where the floor is. It is also the moment the
   player's hands are busiest and the avatar is input-locked and standing
   still. Holding Z during a run does nothing, and a run starting mid-hold
   returns the camera to 1 rather than leaving it stuck in.
2. **Off entirely under `prefers-reduced-motion`** — not tamed, *off*: the key
   is never bound and the hint that advertises it is never built. A camera
   that can be driven in and out four times a second is exactly the vestibular
   trigger that setting exists for, and unlike the room's lights there is no
   information in it to preserve. Nothing here flashes at any setting: it is a
   scale, not a luminance change.
3. **It parks.** Once the camera lands on its target the update does nothing
   at all — no `setZoom`, no `centerOn`. The cost while nobody is holding the
   key is one `isDown` read and two comparisons.

The camera is bounded to the painting (`setBounds(0, 0, 1920, 1080)` in
`buildRoom`), so a zoomed view can never run off the edge of the room. That is
the room's extent, deliberately **not** `CLUB_WALK` — the walk box is the
*floor*, and a camera clamped to it could never show the ceiling rig the zoom
rises out of. Both read the same 1920×1080 stage, so there is still one idea of
how big this room is.

**Z is free here.** The only other claimant in the game is the dungeon's
Z-target (`dungeon-player.ts`), a different scene, and `input-bindings.config.ts`
— the remappable actions — does not name it. The dungeon binding is untouched.
The triggers are free too: no gameplay code reads LT or RT anywhere. Input goes
through `gamepad-poll.ts`, the gameplay world this scene already polls, not
`LibGamepadService`.

**What it costs.** Measured the same way as the table in §10.4 (headless
Chromium on SwiftShader, 1600×900, `__pmdTestApi.frameStats()`), the club sits
at the same fraction of a district's frame rate as it did before the walker —
the added per-frame work is one Arcade step over one dynamic and one static
body, one guarded depth write, one `nearestWithin` over three points, one
reflection texture compare and a `setText` that Phaser early-returns on. None
of it allocates: the prompt's position is two plain numbers on the target
rather than a `MapPoint`, precisely so that gluing the label sixty times a
second does not.

## §10.4a Wiring the door — what is NOT done here

> **Status 2026-11-18: done.** The club has its entrance: the Guild Grounds'
> `stadium` station leads in, and `guild-grounds.scene.ts` hands off with
> `transitionToLazy(Scenes.Club, { from: this.scene.key })`, so a player who
> leaves comes back to the Grounds, at the `stadium-door` anchor
> (`guild-grounds-stations.ts`). The steps below are kept as the record of
> how it was planned; the eager `ClubScene` import they mention is gone (the
> scene is its own chunk, loaded through `shell/game-scenes.ts`).

`ClubScene` ships with **no entrance in the world**: the district scenes were
owned by another change while this was built. The door is one station row and
one handler. To place it:

1. **Add a station** to whichever district gets the club —
   `guild-grounds-stations.ts` (north) or `landing-stations.ts` (south) — as an
   ordinary `DistrictStationDef`:
   ```ts
   { key: 'stadium', anchor: '<a point on that map’s Stations layer>',
     x: <fallback px>, y: <fallback px>,
     labelKey: 'story.rhythm.club.prompt',
     npcId: '0182', npcName: 'Bellossom', cast: undefined }
   ```
   (`district-station-reach.spec.ts` will walk it and fail if it cannot be
   stood next to — that is the check, not a screenshot.)
2. **Handle it** where that scene routes its station keys, with the standard
   two lines:
   ```ts
   const { ClubScene } = await import('../club/club.scene');
   await this.transitionTo(Scenes.Club, ClubScene, { from: this.scene.key });
   ```
   `ClubScene` is exported from `core/scenes/index.ts` too, if an eager import
   is preferred.
3. **`{ from }` is the return address** — `ClubScene.leave()` calls
   `transitionToKey(from)`, so the player comes back to the map they left.
   Omitted, it returns to the hub.
4. Nothing else. The scene needs no preloaded asset, no map JSON and no
   registry change: `Scenes.Club` and its `SCENE_REGISTRY` row already exist.

A test hook can skip the door entirely: `ClubScene.startRun()` is public and
starts a run with the gates it really has.

---

## §10.5 The note highway (second pass, 2026-09-20)

The first build drew a *correct* highway that was nearly invisible: four
hairline lanes over a room full of moving spotlights, a receptor sitting BELOW
its own hit line, and the judgment readout parked under the legend where
nobody looks during a song. The owner's follow-up was "the club needed a lot of
visual and UI improvements". What changed:

- **The highway is opaque** — its own dark panel and border — so the room can
  be as loud as it likes behind it. The scrim over the rest of the screen went
  the other way, *lighter*, so the club is still visible around the game.
- **The receptors are ON the hit line**, drawn as rings the note lands inside,
  and the line is one bright bar across all four lanes rather than four
  per-lane borders. "Now" is a single unmistakable horizontal.
- **A note is a chip, not a character**, and it grows as it falls: the last
  150 ms is what decides the judgment, so it is the part that changes fastest.
- **The judgment lands where the eye already is**, just above the hit line,
  sized by how good it was, and carries **EARLY/LATE** — the one piece of
  information a player can actually act on. Silent on a `perfect`, because
  telling somebody who nailed it that they were 4 ms early is noise.
- **The combo is a tower**, stepping through the four ladder rungs and
  printing its own multiplier (`×1.5`), so a big combo visibly pays more.
- **A progress bar and a seconds-left readout.** The owner's report was that
  the song "keeps going forever"; §10.2a made it a minute, and this is how a
  player can *see* that. The two halves are one fix.
- **The results panel is the reward.** At 154 s it was a footnote; at 60 it is
  a third of the experience. Grade in a ring, an accuracy bar, the tally by its
  own glyphs, the payout on its own bordered line.

**One measurement worth keeping.** Inside `.overlay-wrapper`,
`--ui-font-scale` is **3**, and the game font draws its glyphs at 0.625 of the
em box (`UI_FONT_LINE_HEIGHT`). A `44px` declaration is therefore a 132 px line
box holding an 82 px letter — which is how the grade's "Rank" label ended up
outside its own 132 px ring. Every large number on this overlay carries an
explicit sub-1 `line-height` for that reason.

### The third pass (2026-09-20) — "it doesn't match"

> "Is the rhythm game using the phaser canvas or is it an angular dialog?
> because it looks odd and doesn't match the rest of the UI / games in the
> game."

It is a DOM overlay, and it stays one: fishing is the same architecture and
fits in fine. What did not fit was the **chrome**, which this overlay had
invented for itself instead of inheriting. The single biggest offender was one
missing line — the component never declared a `font-family`, so every word on
the highway and the results panel rendered in the browser's default **serif**
while the menu beside it rendered in Pokemon-MD. Screenshots before and after
are in the job's handoff; the diagnosis took one of them.

What the shared visual language turned out to be, and where each half applies:

| register | who wears it | what it is |
|---|---|---|
| **HUD panel** | the in-play surfaces: topbar, highway, the two towers, the legend | `var(--hud-panel-bg)` + `var(--hud-panel-border)` + a 4px radius + `var(--hud-text-shadow)`, all from `styles.scss`. `dungeon-status-panel`, `dungeon-floor-banner`, `party-sidebar` and the fishing panel are the same three lines. |
| **Dialog** | the results and error panels | `PmdDialogFrame`'s own chrome: `rgba(16, 24, 48, 0.97)`, the `--pmd-menu-border` 9-slice over a `#f8f8f8` fallback, an 8px radius, `14px 18px` of padding. |

Both registers add `font-family: var(--font-family-base)`,
`image-rendering: pixelated` and `-webkit-font-smoothing: none`, and both take
`--pmd-gold` as the accent (the progress fill, the count-in ring, the payout)
rather than the cyan-to-pink gradient that appeared nowhere else in the game.

**Chrome authored in design space multiplies by `--ui-font-scale`, exactly
like a font size does.** The dialog frame is screen space (`zoom:
--ui-magnification`); a raw `6px` border copied from it into `.overlay-wrapper`
draws at a third of the dialog's weight. Font sizes here were already
multiplied for that reason — chrome is not special, it had just never been
said out loud. Where a length would then be silly on a small box (42px of
padding inside a 415px portrait box), it is capped: `min(calc(14px * scale),
calc(--ui-box-h * 0.039))`, first term winning on every 16:9 screen.

**One real bug fell out of the audit.** The results panel said
`border: 3px solid var(--pmd-menu-border, #6a5acd)`. `--pmd-menu-border` is a
border-**image** value (`url(…) 8`); in a `border` shorthand the declaration is
invalid at computed-value time, every longhand resets and `border-style` lands
on `none` — so the panel had a border only until the CDN asset finished
loading and none afterwards. Same trap the home editor's d-pad documents. The
frame's idiom is the correct one: a `border` shorthand with a real fallback
color, `border-image` on its own line. `rhythm-input.spec.ts` now audits both
this and the missing font-family, because a typecheck sees neither.

### Fitting the box, which is not always 1920×1080

`--ui-box-w/h` is sized to the **container**, not pinned. Measured
2026-09-20 with a headless probe at four viewports:

| viewport | canvas | design box | before | after |
|---|---|---|---|---|
| 1920×1080 | 1920×1080 | 1920×1080 | fits | unchanged, to the pixel |
| 1366×768 | 1366×768 | 1920×1080 | fits | unchanged |
| phone landscape 844×390 | 844×390 | 1948×900 | fits | fits, highway unchanged |
| phone **portrait** 390×844 | **390×180 strip** | **900×416** | **broken** | fits |

Portrait was not "cramped", it was *absent*: a fixed 640px highway and a fixed
996px stage inside a 416px box, with `base-ui-overlay`'s `overflow: hidden`
eating the rest. The hit line, the receptors and the whole results panel were
off-canvas, and the stage overhung the left edge by 21px.

The fix is structural rather than cosmetic: every structural length is
`min()`/`clamp()`ed against the box, and the hit line is a **fraction** of the
highway (0.206 — the 132/640 the feel was tuned at) instead of a constant, so
`notePercent()`'s 79% keeps landing on it at any height. The two display
numerals cap at a fraction of the box height as well; body text never does,
because it already sits at the magnification floor and shrinking it is the one
thing that floor exists to prevent.

The portrait strip additionally gets **one device-class branch** — the same
`(hover: none) and (pointer: coarse) and (orientation: portrait)` query
`phaser-game.component.scss` and `touch-controls` already use — which drops the
legend and the hint and reflows the results tally to three columns. A media
query is the only thing that can see that case: `--ui-box-h` cannot tell "short
box" from "small screen", and the two want opposite answers. Dropping the
legend costs nothing a player needs — §10.7's 1.4.1 argument rests on the
lane's position, the glyph on its receptor and on every note, and the
receptor's accessible name, all three of which the legend merely repeats.

### The touch path: the receptors ARE the buttons

The virtual pad's face diamond already reached the lanes (it writes a synthetic
`Gamepad` that `laneStateFromPad` reads like hardware), but on a landscape
phone that diamond is a ghost-faint cluster in the corner and in portrait it is
below the canvas entirely. Asking a player to hit ▲ by pressing a `Y` an inch
away from it is not a rhythm game. Each receptor now takes `pointerdown`
directly — `pointerdown`, not `click`, because a rhythm press is judged on the
frame it happens — and is a real `<button>` with the lane's name, sized to a
`56px` design-space minimum, which is 24 real px at the magnification floor and
therefore SC 2.5.8's target. Probed on both phone viewports: a tap moves the
machine's tally, the device prompt flips to touch, and the hint reads "Tap the
lanes" (`story.rhythm.ui.touch`, new in en/es/ja).

**Contrast, recomputed rather than eyeballed**, against each color's real
composited background (worst case: a white spotlight behind the scrim behind
the panel). Worst text pair 6.09:1 (`#ff8f8f` miss pip on a tally row) against
1.4.3's 4.5:1; worst non-text 6.70:1 (the gold progress fill against its track)
against 1.4.11's 3:1. The palette it replaced also passed, at 5.42:1.

**A budget note for whoever is next.** This component's compiled styles are
11.6 kB against `anyComponentStyle`'s 12 kB **error** budget. It went over
during this pass and was brought back under by factoring the per-lane and
per-tier colors into one custom property each, not by raising the budget. If
you add rules here, expect to pay for them somewhere else in the file.

---

## §10.5a Input — and which of the two worlds it is

The app has two input worlds (CLAUDE.md): `LibGamepadService` moves DOM focus
for Angular menus, and gameplay polls `navigator.getGamepads()` directly
through `gamepad-poll.ts`. **A run is gameplay** — a press has to be sampled on
the frame the note is judged, and a focus-moving service cannot express "two
arrows at once" — so the lanes poll. `LibGamepadService` still owns the results
panel, which is a menu. `rhythm-input.ts` is the whole of the mapping:

- **Keyboard**: arrows and WASD, by `KeyboardEvent.code`, so WASD stays under
  the same four fingers on AZERTY.
- **Pad**: d-pad, left stick past a 0.5 deadzone (wider than movement's 0.3 —
  a stick resting at 0.35 would hold a lane down forever, and a lane held
  forever never rises again), **and the face-button diamond mapped
  positionally** (A→down, B→right, X→left, Y→up). On a lot of pads the d-pad
  is the worst input on the controller, and a rhythm game is where that shows.
- **Edges, not held.** The loop samples a `LaneHeld` per frame and plays
  `risingEdges(previous, current)`. That is also what makes keyboard
  auto-repeat harmless.

## §10.5b The clock is the music

`RhythmService` judges against `MusicService.positionMs()` — where the song
actually is — and not against a frame counter. The two diverge the moment the
tab is throttled or the mp3 stalls, and when they diverge the frame counter is
the one that is wrong, because the player is listening to the audio. The wall
clock is only the fallback: during the count-in (before the music starts) and
for a browser that will not report a position. `positionMs()` returns `null`
rather than `0` for "no clock" precisely so those two cases are separable.

The run opens with a **2.6 s count-in** — it must exceed the 1.8 s note
approach, or Stadium Rave's first note (at 0.337 s) would start already past
the top of the highway. `rhythm-scoring.spec.ts` asserts that ordering.

---

## §10.6 Multiplayer — dancing together

**Built:** shared presence and wardrobe, discovery, a ready-up lobby, a shared
song timeline, late joining, relayed note judgments, peer lanes and final
standings. The original pre-lobby party path (`RhythmService.start()`, shipped
2026-10-04 in #598) still advertises a song immediately: another party member
joins that run rather than restarting it. `danceAlone()` stays private.

### Two transports, one identity per dancer

`RHYTHM_TRANSPORT` combines the Trystero party room and Zosma's world `club`
room. Party-only play needs no world server; the world relay lets strangers
on the same floor discover and join. Both receive paths validate messages
with `parseRhythmMessage` before session state changes. Sender identity, run
identity, authority generation and increasing sequences bind updates; names
come from presence, never from score packets.

Inside a world's club, the canonical id is the world id, for ourselves and
party mates whose presence `wid` places them there. The world copy wins and
the duplicate party copy is dropped. A mate outside that club keeps their
party id; `authority.coordinatorId` is translated between the two id spaces
at the party boundary. Roster differences announce arrivals and departures
once. Mixed parties (members outside the world or in another world) do not
share the strangers or a complete canonical roster: they can elect separate
coordinators/runs. The shared server clock supplies their time base; it does
not make those different run identities equal.

### The song clock and the trust boundary

`ServerClock` samples `GET /pmd/daily`, estimating the server offset at the
request midpoint, approximately ±RTT/2 under symmetric latency. It advances
monotonically, re-syncs on return/focus and every 30 minutes while visible.
This is song synchronization, not a precision beat clock. At run creation or
join, the session freezes server time minus its monotonic clock; re-syncs
cannot step the song mid-run. A trusted follower maps a `server` anchor
directly. Offline/untrusted clients, or a `local` anchor, use NTP-style
coordinator samples (lowest-RTT fraction, bounded RTT/age, periodic resampling).
Audio is sought/nudged onto that timeline; local audio remains the judgment
clock. Late entry keeps the run id and current position; a departed
coordinator hands over with the same timeline and a new generation.

Scores and hits are self-reported and cosmetic. A peer cannot pay us: rewards
read only our own machine and settle once per run id. Nothing pays for rank,
peer score or peer pips; there is no server anti-cheat referee. For unwanted
strangers, mute & hide excludes their presence and rhythm messages. Party
mates stay visible, matching the town's rule.

### What the room does now

Owner, 2026-09-21: "when in the stadium (dance room), it doesn't support
multiplayer (players aren't able to see each other in there, they get a
different instance it seems and their body remains in the hub world while they
are in the dance floor)". Two symptoms, one omission — the club had
`world: false` and never broadcast a `location`, so from outside a dancer was
an idle body left standing on the lawn, and from inside there was nobody to
see. It now carries the tag (`presence: 'club'` in `SCENE_REGISTRY`),
announces its arrival on the first frame of `onCreate`, broadcasts position on
the districts' own 50ms tick, and draws its peers with `PeerGhostLayer` — the
same reconcile the districts use, differing only in scale, label raster and
y-sort. `club-presence.spec.ts` is the guard; `__pmdTestApi.worldGhosts()` is
how a probe asks what a dance floor is drawing.

**Wardrobe (2026-09-22).** Owner: "Wardrobe items aren't reflected in the
Stadium dance floor. Is it replicated to other players for them to see too?"
Three separate gaps, each of which looked fine on its own:

1. **The club never broadcast what you were wearing.** The local avatar was
   wardrobe-bound and every client already dresses its ghosts off presence —
   but the `accessories` field was only ever written by `DistrictScene`.
   Presence is a merge, so a hat survived the walk in from the Guild Grounds
   and nothing else: not a reload→rejoin inside the room, not joining a party
   from the dance floor, and not a wardrobe or leader change while the room
   was live (the bind updated the driver and stopped). `ClubScene.bindWardrobe`
   now does what a district does — apply locally, broadcast — and it runs
   ahead of the sheet fetch, so a slow CDN delays the avatar and never the
   broadcast. `wardrobePresence` is the normalization both ends share.
2. **The room spawned you facing `up`.** Both hats render *behind* the head
   for an up-facing and the pendant is hidden outright (`accessories.config`),
   so a player who walked in, stood still and looked for the hat they had just
   put on found nothing — with the whole feature working. You face the camera
   now, like the crowd; a peer's ghost spawns at the facing presence reports
   rather than at a hardcoded `down`.
3. **The depth bracket was a dungeon's.** `BALANCE.accessoryDepthOffset` is
   0.1, which is a tenth of the gap between a dungeon's flat bands — and a
   QUARTER of this entire floor, whose bodies y-sort into ~25.3–25.7. A hat
   could sort across other dancers. A y-sorted room passes
   `BALANCE.accessoryDepthOffsetSorted` (0.0005, under `SHADOW_DEPTH_GAP`)
   instead, so an accessory can never leave its own body.

Reflections carry accessories too: `updateWornReflections` mirrors each rig
attachment into the polished floor, reconciled against the live rig every
frame because `setAccessories` destroys and rebuilds it.

Proving it needs two browsers, so it is a harness scenario rather than a spec:
`node scripts/mp-two-clients.mjs --stadium` equips on A, walks both in, and
compares what A wears against what B *draws* — equipped outside, changed
inside, and across a reload→rejoin. It exits non-zero, like `--items`.

### The lobby, the dancer cap and the hit relay (2026-10-06)

`RhythmSessionService`, `RhythmService` and the lobby panel are wired.
`enter()` remains the immediate-start/late-join path; `openLobby()` is the
explicit ready-up path. Specs: `rhythm-lobby.spec.ts`, `rhythm-lobby-run.spec.ts`.

- **A lobby is a run in its `lobby` phase.** `openLobby()` joins the one the
  room advertises or proposes one (simultaneous openers resolve like
  `enter()`'s proposals). Members are the ordinary participant rows, `waiting`
  or `ready`, so departure, sequence binding and handover come with them.
- **Start.** The coordinator's `startLobby()` (which counts as its Ready), or
  every member, two or more, ready for `lobbyAllReadyDelayMs`. A single
  un-ready cancels that wait. The count-in is published at once in the run's
  time base. Only `ready` members go in. A `waiting` member is never pulled
  into a song (WCAG 2.2.1): its lobby reads "started", and `enter()` joins it
  late. A lobby with no start and no membership change for `lobbyIdleMs`
  ends `cancelled`. A host who leaves hands it over, and the last one out ends it.
- **Cap.** `maxDancers` seats eight dancers in a run, the coordinator included. A joiner in a
  room with fewer peers than seats cannot meet a full run and just announces
  itself. Otherwise its first update goes to the coordinator ALONE, and the
  reply is the seat, or a targeted `reject 'full'`. Nobody else ever draws a
  row for a joiner who was turned away. Only one run is discoverable per club,
  so a full run leaves "Dance alone".
- **Hits.** `report(progress, hits)` buffers `{ note, judgement }`, and the
  next participant update (still every `scoreIntervalMs`) carries them as
  `hits`. `peerHits` keeps the last `peerHitsKept` per sender, bound to the
  transport sender like the rows. A lost update loses pips, nothing more.
- **Budget.** Eight dancers over a 60 s song: on the server time base the
  coordinator sends 3/s and everybody else 2/s. On clock samples, followers
  stretch their re-samples (`coordinatorClockRepliesPerSec`) so the
  coordinator stays at ~3.8/s, inside the relay's 6/s. These are sender
  rates, not total relay cost: world broadcasts fan out room-wide, including
  spectators. Eight dancers emit roughly 17 messages/s on server time; in a
  50-player club that is about 833 deliveries/s (17 × 49), before presence
  and other room traffic. The eight-seat cap bounds senders, not recipients.

**`RhythmService` in the lobby.** The run orchestrator follows the
session's lobby; the star reaches it through the choices below.
Spec: `rhythm-lobby-run.spec.ts`.

- `openLobby(chartId)` loads and clips the chart, fingerprints it and starts
  `prepareSynced` BEFORE asking the session, so the count-in waits on nothing.
  Phase `lobby` while we are in it; `holdsMusic` stays false there, so the club
  keeps its ambience. Outside a party it is an ordinary solo run, like `start()`.
- When the lobby starts and we were ready, the join is `start()`'s own from
  the prepare onward (`joinSynced`): the session hands `enter()` the started
  run. Waiting, we stay in `lobby` with `syncStatus` `lobby-started`, and
  `start()` is the late join. A seat refused surfaces as `refused: 'full'`.
- `danceAlone(chartId)` is the private solo run: no discovery, nothing on the
  wire, so nobody can late-join it.
- `RhythmEvent.note` (the chart index, on a hit or a miss) is what `judge()`
  forwards as `{ note, judgement }` through `session.report` in a synced run.
  The payout is unchanged: our own machine, once per `runId`.

**The lobby panel and the star's choices (2026-10-06).** Specs:
`rhythm-lobby-panel.spec.ts` (the panel per mode, the live region, the pad),
`club-lobby.spec.ts` (the star's choice), and the `roomRun` / `choose` blocks
of `rhythm-lobby.spec.ts` / `rhythm-lobby-run.spec.ts`.

- **The star.** `ClubScene.startRun` asks `starEntry(peersHere().length)`.
  Alone on the floor (muted strangers do not count) it is the old immediate
  `start()`, still advertised and joinable late. With company it is
  `RhythmService.choose()`: phase `choose`, nothing loaded and nothing sent
  until a choice. The choices are ONE of "Open a dance lobby" (nothing
  advertised), "Join <host>'s lobby" (a lobby advertised) or "Join the song"
  (a run playing), then "Dance alone" and Leave. "Open" is not offered beside
  an advertised lobby, because `openLobby()` would join that lobby anyway (one
  discoverable run per club).
- **What the floor knows** is `RhythmSessionService.roomRun`: `selectRun()`'s
  run as `lobby` or `playing`, its host by the party's name, and a lobby's
  member count as this client has heard it. A lobby member answers a
  newcomer's first hello with a targeted participant update, so somebody who
  walks in after the lobby filled still counts it right. No wire change.
- **`RhythmLobbyPanelComponent`** is display-only and owns its own styles
  (the overlay's 12 kB budget). The overlay hands it a `RhythmLobbyView` and
  answers its `RhythmLobbyAction`s. Its modes: `choose`, `open` (members with
  "Ready" / "Not ready" and "Host" as text, Ready as `aria-pressed`, Start
  for the host only, the all-ready countdown), `started` ("The song started —
  join now?"), `full` and `incompatible` (Dance alone first), and `closed`
  (the lobby ended idle).
- **Input.** The overlay's `.panel` wrapper is the `claimInput` element with
  `guardConfirm`, because the panel opens under the press that asked for it.
  Every control is a real button. Escape and Ⓑ are `close()`, which leaves the
  lobby. Focus goes to the first control when the panel appears (always the
  player's own doing) and never moves for anybody else's.
- **The live region** (the overlay's one polite region) says: opened or joined
  once per lobby; "<name> joined / is ready / left", several at once as one
  count per kind; "Starting in 3" once; "The song started without you"; the
  refusals. The members who answer a fresh join inside
  `lobbyArrivalQuietMs` are listed, not announced as arrivals. The countdown's
  ticks (`lobbyCountdownTickMs`) redraw the number and are never announced,
  and under reduced motion it does not pulse.
- **The floor notice** is a second small polite region outside the overlay's
  active block: "<name> opened a dance lobby — talk to the star to join", once
  per lobby while we are on the floor. The star's canvas nameplate shows the
  same news with the count (`starLobbyLine`), which is decorative.
- `syncNotice` has `refused-full` now. A full lobby is the panel's `full`
  mode. A solo run after a full `enter()` says "That dance was full" rather
  than the incompatible-chart line every refusal used to get.

**The others' preview lanes (2026-10-06).** `RhythmPeerLanesComponent`,
fed by `peerHits` and `participants`; spec `rhythm-peer-lanes.spec.ts`.

- Up to `peerLanesShown` (3) other dancers get a strip: name, score and
  combo, and the four lanes with their recent judgments as pips. Party mates
  come first (`RhythmService.isPartyMate`: still in the party room), then
  join order (`joinPositionMs`, then the order the session heard them). It
  never reorders on a score. The board still lists everybody.
- A pip sits at its NOTE's chart time on our song clock, in the window
  [now − `peerLaneWindowMs`, now]. It falls from the lane glyph the way a
  note falls past the hit line, so the hit relay's ~0.5–0.8 s delay places it
  correctly instead of late. Under reduced motion nothing slides: each lane
  shows its latest hit on the now edge until it ages out.
- Not color-only: perfect is a diamond, great a dot, good a ring, a miss a
  cross. A lane is its position and its `LANE_GLYPH`. The strip is
  `aria-hidden` and announces nothing, because the board's rows already carry a
  sentence per dancer, and the player's own feedback and live region are
  unchanged.
- Placement: on a wide box it is the stage's right gutter, mirroring the
  board's left one. On a narrow box it sits beside the board in the overlay's
  `.stage-top` strip, so a party costs the highway one strip's height (capped
  at 42%), never the receptors, Leave or the results.

**The results' standings, and Again (2026-10-06).** `RhythmStandingsComponent`,
fed by `participants` for the run `RhythmService.resultRunId` names; specs
`rhythm-standings.spec.ts`, `rhythm-results-input.spec.ts`.

- A shared run's results panel adds a table under the payout: place, name
  (ours is "You", in gold), score, notes (`judged/accountable`), best combo
  and state, plus "came in at m:ss" under a late joiner's name. It is drawn
  only when the result is from a shared run and somebody else has a row: a
  solo result never shows the previous run's dancers, which the session keeps.
- Ranked by score, ties sharing a place (1, 2, 2, 4), the peer id ordering a
  tie. A dancer still going reads "Still dancing" and the table follows their
  score live, so rows can move. Nothing in it is focusable: focus stays on
  Again. Final rows use the board's words (Finished, Left, Dropped).
- When we walked out or dropped, the session no longer has our row, so the
  overlay rebuilds it from our own result and snapshot.
- The column says "Notes", not accuracy. A participant update carries
  `judged`/`accountable` but no tally, and a finisher has judged every note it
  was accountable for, so that ratio is coverage and not accuracy. Weighted
  accuracy for others would need the tally on the wire.
- One line under it: "Scores are reported by each player's game." The scores
  are cosmetic, and they come from the other dancers' own clients.
- The live region says "You placed 2nd of 4." once, when nobody is still
  dancing. That happens in the same line as the summary when everybody was
  already done, and on its own when the last final row arrives. No other
  standings update is announced.
- Again: with anybody else on the club floor (the club's `peersHere`, passed
  in through `RhythmService.setFloorCompany`, the same rule the star uses),
  it calls `openLobby` on the same chart, which joins their lobby if they
  opened one first. Alone, it starts the song at once as before. The pad claim
  and the Again → Leave walk are unchanged.

### Independent judgment and late entry

Every player's run is an independent, locally-scored `RhythmMachine`.
Neither a peer's press nor a host acknowledgment is needed to judge a note.
The scoreboard relays scalar progress every `scoreIntervalMs` (500 ms), with
bounded hit batches; a dropped update leaves a stale row or missing pips,
never a local miss. Final rows remain for the results standings.

`new RhythmMachine(chart, RHYTHM, joinAtMs)` marks notes already past their
window as `skipped`. They are excluded from accuracy, so a late joiner can
earn an S for the bars they played. Score and money are absolute tallies,
so joining at the last chorus earns less than dancing the whole song. The
shared timeline supplies `joinAtMs`, while each client judges against its
own audio. Nothing in the shared board changes scoring or pays a rank.

---

## §10.7 Accessibility (WCAG 2.2 AA)

The lobby uses polite status announcements for opening/joining, grouped member
arrivals/readiness/departures, the start once, refusals and "The song started
without you". Countdown redraws and hit pips announce nothing. There is no
forced timer: ready is explicit, unready cancels auto-start, and a host Start
includes only ready members. A waiting member keeps the join-late choice;
focus stays put when someone else acts. The idle cancellation closes a stale
lobby without starting its waiting players.

- **1.4.1 Use of Color.** A lane is identified by its fixed screen position,
  by a glyph (`◀ ▼ ▲ ▶`) drawn on **both** its receptor and every note in it,
  and by an accessible name in the legend under the highway. Color is a
  fourth, decorative channel — delete it and nothing a player needs is lost.
- **2.3.3 / reduced motion.** The spotlights **park** (they do not go out),
  the RGB floor keeps its rainbow and stops rotating, the beat swell is zero,
  the spark emitter is never created, the judgment pop and the combo breath
  are off, and the dancers hold their idle. Every decorative glow is dropped.
  The notes keep moving, because the notes moving *is* the game — there is no
  version of this feature that honors a motion opt-out by freezing its own
  subject.
- **2.3.1 Three Flashes.** The RGB floor is the largest changing surface in the
  game, so this is asserted rather than asserted-by-comment
  (`club-stage.spec.ts`). It never flashes, it *rotates*: one step of a 64-step
  hue ring at a time, ~2.7 steps inside the third of a second the rule
  measures, over a near-black floor at 0.34 alpha. The beat swell is 2.08 Hz
  and a few percent of alpha. Nothing on the overlay blinks either — the
  receptor's acknowledge is a 90 ms fade on an element a fraction of a percent
  of the screen, and the combo tier breathes on a 1.2 s cycle.
- **4.1.3 Status Messages.** The live region announces the **phase changes and
  the final result only**, never per-note. At 2.2 notes a second, a per-note
  announcement is a denial-of-service on a screen reader and buries the one
  message that matters. The per-note readout is visual and `aria-hidden`.
- **2.1.2 No keyboard trap.** Escape leaves in every phase, including mid-song,
  and a run abandoned mid-song still pays what it earned.
- Every string is an i18n key (`story.rhythm.*`) in en/es/ja.

---

## §10.8 Built vs deferred

**Built:** the chart format and its parser; the one-minute run cap (§10.2a);
the timing/judgment/combo/score machine; payout and grades; keyboard/WASD/pad
input; the DOM note highway with its results panel; the club scene with moving
lights, an RGB floor, reflections, a bar and fifteen dancing Pokémon (§10.4,
§10.4b); the star dancer's entry point; the real 245-note Stadium Rave chart
and the generator that made it; 90-odd unit tests over the parts that have to
be right; and, since 2026-09-21/22, the shared ROOM — presence, peer ghosts,
and the wardrobe replicated onto them and into the floor (§10.6). Shared
runs, both transports, the lobby, clock fallback, hit relay, preview lanes
and standings are built too, and so is the scoreboard.

**Deferred, deliberately:** a second song (the registry is a file name, so it is a chart plus a
row); per-note SFX (the music is the feedback, and a click per note fights the
song — worth a playtest before adding); hold/slide notes (the format has room:
a `d` duration field would be additive); a difficulty selector (the windows are
config, so this is a second `RhythmConfig`, not a code change); and the door
into the world (§10.4a), which belongs to whoever owns the district map.

---

## §10.9 Tests

`rhythm-scoring.spec.ts`, `rhythm-machine.spec.ts`, `beatmap.spec.ts`,
`rhythm-input.spec.ts`, `club-stage.spec.ts`, `club-presence.spec.ts` — all of
them pure, none of them building a canvas. The last one covers the shared room
(§10.6): the registry tag, the ghost reconcile against scene doubles, and what
the club puts on the wire about what you are wearing. What it cannot cover is
two browsers disagreeing — the wardrobe probe is
`mp-two-clients.mjs --stadium`.

The shared-song unit guards include `rhythm-session.service.spec.ts`,
`rhythm-transport.spec.ts`, `rhythm-lobby.spec.ts`, `rhythm-lobby-run.spec.ts`,
`rhythm-peer-lanes.spec.ts`, `rhythm-standings.spec.ts` and
`rhythm-results-input.spec.ts`. They cover the transport/id rules, time base,
lobby membership, ready/start/late-join behavior, relayed pips and final rows.

`node scripts/mp-two-clients.mjs --stadium-dance` against
`ng serve --port 4201` launches two separate Chromium processes in one party.
It first checks the pre-lobby immediate-start path, then the lobby notice and
join, all-ready auto-start with the same run id and positions within clock
error, each client's relayed hits at the other client's pressed chart indices,
and both final standings. A second lobby checks B leaving mid-song without
restarting A; a third starts with B unready and checks the Join the song offer
without forcing B into play. Lane presses use the real service judgment path,
not injected score/hit packets. Failures exit non-zero. Boot uses the normal
dev gate or `environment.debugHooks` in a built test app, never `?debug`.
Browser verification is pending until the scenario has run successfully.
Outside a job container, from `apps/pmd-online`, start
`pnpm exec ng serve --port 4201` in one terminal, then run
`node scripts/mp-two-clients.mjs --stadium-dance --url http://localhost:4201`
in another. `--headless` is optional. The dance mode refuses to launch when
`FLEET_AGENT_JOB` is set. Automated jobs verify code with lint, both typechecks
and the full unit suite; e2e is left to CI. A committed scenario alone is not
evidence that it passed in two browsers, and acceptance/merge must wait for
that operator verification.

Worth calling out three:

- **The shipped chart is tested as data.** `beatmap.spec.ts` parses
  `public/beatmaps/stadium-rave.json` and asserts it stays *playable*: every
  lane used, no two notes closer than a perfect window, no same-lane repeat
  inside a good window, density between 0.8 and 6 notes a second. Stated as
  bounds, not a golden, so a re-run with a different threshold is allowed to
  differ — but a regenerated chart that is unplayable goes red.
- **Determinism**, the property §10.6 leans on: two machines fed an identical
  press log produce identical results, misses included.
- **The config's own invariants** — windows strictly nested, combo ladder
  ascending, grades descending and open at the bottom, count-in longer than
  the note approach — so a tuning pass cannot quietly produce a game that
  cannot be played.

## Open items

- #155 #153 Munchlax's rock-paper-scissors and the well's coin flip, built
  to doc 21 §4's design; this doc only builds the yard around them. The
  code has an `rps` station on the Guild Grounds and a coin flip in the
  casino; no doc records either ticket closed.
- none (backlog ideas, "not launch", never approved for build) §4.5: Bidoof
  Dam, Kecleon's Haggle, the sliding puzzle, checkers, dodgeball and
  Wobbuffet's Who-am-I.
- none (owned by doc 72) §10.8's Stadium list: a second song, hold notes
  and a difficulty picker. Chart format v2 carries holds and three
  difficulties; `RHYTHM_SONGS` has one song, and runs play `normal`.
- none (wants a playtest first, §10.8) Per-note SFX in the Stadium.
- none (bookkeeping, no build work found) The Definition of done's
  unticked rows: the yard's tables stand in the Guild Grounds (`TableProp`
  in `guild-grounds.scene.ts`, presence `'north'`, so no `'yard'` location
  exists), and the §8 WCAG pass was never recorded as verified.
