# 26 — Minigames: the Play Yard, shared tables, and the games on them

_Status: first pass, 2026-09-09. One of the six feature documents under
[doc 19](19-town-features.md), whose §1 (the three rules), §5/§5.1 (authority,
cosmetic results) and §8 (the table protocol as shared infrastructure) bind
this document. [Doc 21 §4](21-progression-web.md) already designed Munchlax's
rock-paper-scissors and the well's coin flip, and fleet tickets **#155** (RPS)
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

**Unlock**, as data in `shared/config/town-features.ts` (doc 19 §3):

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
   from `tableSeed` through the shared helpers in `shared/lib/dungeon/rng.ts`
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

The registry is `shared/config/minigame-registry.ts`:
`MINIGAMES: Record<MinigameId, MinigameDef<unknown, unknown>>`, and the yard's
tables, the home's table furniture and the dojo's sparring lobby (doc 25) all
look games up there.

---

## §3 The table protocol

Doc 19 §8 names this as shared infrastructure: **one generic seq'd table,
built once, used by minigames and by doc 25's sparring lobby.** It is the
floor protocol with the floor-specific parts removed.

### 3.1 What is lifted from floor sync, and what is copied

`FloorHost` (`shared/lib/multiplayer/floor-host.ts`) is `private emit(body)`
minting `seq: this.nextSeq++` (`:34-36`), `resumeFrom(seq)` for host
migration (`:30-32`), and a validate-intent → ordered-events method. The
reducer side (`floor-state.ts`) is `applyEvent` dropping `event.seq <=
state.seq` (`:240`), `floorStateHash` (`:406`) and the gap → snapshot rule in
`floor-sync.service.ts` (`:507-510`). None of that is floor-specific except
the event vocabulary.

| Piece | Reuse | Home |
|---|---|---|
| seq minting, `resumeFrom`, host election (lowest peerId) | **lift** into `SeqTable<S,M>` | `shared/lib/multiplayer/seq-table.ts` |
| stale-seq drop, gap detection, snapshot request | **lift** | same |
| 5 s hash cadence (`floor-sync.service.ts:236`), mismatch → snapshot | **copy the rule**, generic over `def.hash` | `TableSyncService` |
| `FloorSimState` peers/rounds/enemies | **not used** — a table has seats, not rounds | — |
| `MAX_PEERS`, presence sweep strikes (`protocol.ts:229-240`) | **copy** the constants, not the code | `table-protocol.ts` |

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
  is a resign after `BALANCE.yardLeaveGraceMs` (default 20 s) so a phone
  backgrounding for a moment does not forfeit. Timeouts exist only when a
  clock was enabled (§8).
- **Desync.** Host broadcasts `stateHash` every `BALANCE.yardHashEvery`
  events (default 4); a mismatch requests `tblSnap`. A seq gap requests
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
"any game" table, all listed in `shared/config/yard-props.ts`. Interact opens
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
label the guild interior uses. The boards themselves are DOM (§6) and need no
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
same colour) = draw; resign; draw by agreement via `drawOffer`.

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
which is a free characterisation win. Each cell also carries a text label
(`♔ ♕ ♖ ♗ ♘ ♙` glyph + side name) for §8, and a high-contrast outline per
side, so the sprites are decoration over an accessible board, not the board.

**NPC policies** (`persona` from `YardPersona`, §4.4):

- *Munchlax* — random legal move with a strong bias to captures and to
  giving check (`BALANCE.yardMunchlaxCaptureBias`, default 0.7). This is his
  tell made mechanical: he cannot resist taking a piece, and a player who
  offers one gets a free tempo. He talks about it (`story.yard.munchlax.
  took-it.1`: "I took it. I know. I *know*.").
- *Alakazam* — minimax with alpha-beta, depth 3, material + mobility
  evaluation, **node cap** `BALANCE.yardAiNodeCap` (default 60 000) after
  which the best move so far is returned. Synchronous, on the host's main
  thread, budgeted: at depth 3 with alpha-beta and a 60k cap a typical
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
any of the nineteen, and same-colour picks are refused by `legal()` of the
*lobby* state, not by the game. State: 42 cells + side to move + the drop
list. Hash: cells + side.

NPC: all personas use a one-ply lookahead (win now, else block a win, else
prefer centre columns), which is enough to be a fair opponent and which is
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
localised in all three packs, and doc 20 §5's chatter can reference the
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
| `yardTicketsPerWin` | 2 | tickets for a win, any table, any opponent |
| `yardTicketsPerDraw` | 1 | |
| `yardTicketsPerLoss` | 1 | showing up is rewarded; the cap is the balance |
| `yardTicketCapPerDay` | 10 | per **day key** (doc 21 §4; `DayCycleService` when M-F lands, local key otherwise) |
| `yardLeaveGraceMs` | 20 000 | §3.3 |
| `yardHashEvery` | 4 | §3.3 |
| `yardAiNodeCap` | 60 000 | §4.1 |
| `yardMunchlaxCaptureBias` | 0.7 | §4.1 |

**Identical against NPCs and against peers.** That is the rule that makes
MP-1 hold without a server: a P2P result cannot earn more than a solo one,
so a claimed result is worth exactly what an honest solo game is worth, and
the daily cap bounds even that. Tickets are written locally when
`terminal()` fires on *your* client for a game *you* were seated at — the
`ended` event is what everyone sees, but the ticket write reads your own
seat's result in your own state.

**The prize wall** is Munchlax's second dialog tab: furniture tables for the
home (doc 22 §5's `table:` items — the chess table furniture costs
`BALANCE.yardPrizeChessTable` tickets, default 30), quick-chat phrases
(doc 23's "Good game" family, 5 tickets each), and titles for the player
card (doc 19 §4; "Munchlax's Nemesis" at 10 wins against him). Prices are a
`yard-prizes.ts` config table, and every prize is cosmetic. **Nothing here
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
would be, and nothing is greyed.

---

## §6 UI

One `TableDialogComponent` (`shared/components/dialog/table-dialog/`) in
`PmdDialogFrameComponent` chrome — no new panel styling, per `CLAUDE.md` —
hosting the game's view component in its body slot. It has two states:

**Lobby** — the header slot shows the table name and the prop; the body lists
seats (team name + leader sprite, or the NPC picker for an empty seat), a
Ready toggle per human seat, the spectator count, the game's options (Gummi
colour, board size, the clock toggle — off by default, §8), and the opener's
Start. Joining as a spectator shows the same panel read-only with "watching"
in the title. Party members who are not at the table see nothing; the table
is only ever entered through its prop.

**Game** — the body is the game's view. All three launch games share a
`BoardGridComponent`: a CSS grid with `role="grid"`, one `role="gridcell"`
button per cell, `aria-label` per cell ("e4, Bidoof pawn, white"), and a
roving tabindex. Selecting a piece marks legal destinations with **a shape
and a label**, not a colour alone (a small ring glyph plus `aria-describedby`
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
with a 200 ms rotate; both honour the app-level reduced-motion opt-out
(`--ui-motion-shift`, `styles.scss:135-141`) by collapsing to an instant
swap. Every animation is decoration over a state that is already rendered.

The e2e hook is one line in `HUB_STATION_DIALOGS`
(`test-api.service.ts:29`): `yard: TableDialogComponent`, plus a
`__pmdTestApi.openTable(propId)` that resolves the prop and opens it.

---

## §7 Story integration

- **`square.yard` scene** (`core/scenes/hub-world/yard-opening-cutscene.ts`,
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
- **Sides by colour, shape and text.** Each side has a colour, a distinct
  outline shape, and a text side name; the selected cell and legal
  destinations use a ring glyph plus text, never colour alone (1.4.1).
- **Focus management.** On turn change, focus moves to the mover's last
  piece cell for the side now to move, or stays put for the waiting side;
  focus never jumps on an opponent's move mid-navigation.
- **Touch targets** ≥ 44 px (2.5.8) at every supported viewport; tap-tap
  only (2.5.7 needs no alternative).
- **Reduced motion** honoured (§6); no information is carried by animation.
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
- **e2e** (deploy-time only, never in a fleet job): open the yard prop, play
  a Gummi Drop against Munchlax by keyboard only, then by the virtual pad
  under `hasTouch: true, isMobile: true`, and assert the result announcement
  text.

## Definition of done

- [ ] `MinigameDef` contract + `MINIGAMES` registry; three launch games implemented as pure modules with `hash()`
- [ ] `SeqTable` + `TableSyncService` + six `tbl*` actions in `PartySessionService`; host migration, snapshot, hash cadence
- [ ] `TableProp` in the yard scene; `PresenceLocation` `'yard'`; home furniture `table:` hook consumed (doc 22)
- [ ] `TableDialogComponent` with lobby + game states, `BoardGridComponent`, all three input worlds
- [ ] Five personas with six line families each, keyed in en/es/ja; validator reads `yard-personas.ts`
- [ ] Tickets, cap, prize wall, `pmdTownRecords.yard`; identical NPC/peer rates
- [ ] `square.yard` scene, Charter row, board notices
- [ ] Every §9 spec green; `combat-replay.golden.spec.ts` untouched and green
- [ ] WCAG 2.2 AA per §8

---

## Ticket decomposition

**T4 — Play Yard & tables** (doc 19 §9). One L ticket, or two if the fleet
prefers M-sized work: **T4a** contract + `SeqTable` + Gummi Drop + lobby
dialog; **T4b** chess + Concentration + personas + prize wall + the
`square.yard` scene. T4b depends on T4a's run.

- **App:** `pmd-online`. **Depends on:** T0 (the Charter row, `pmdTownRecords`,
  the Gate evaluator). **Shares** `core/services/party/**` with T1 (chat adds
  its own action in the same `joinParty()` block) — declare it as a touch so
  the two serialize rather than merge-conflict; whichever lands second
  rebases one hunk.
- **Touches:** `apps/pmd-online/src/app/shared/lib/minigames/**`,
  `apps/pmd-online/src/app/shared/lib/multiplayer/seq-table.ts`,
  `apps/pmd-online/src/app/shared/config/{minigame-registry,yard-props,yard-personas,yard-prizes}.ts`,
  `apps/pmd-online/src/app/shared/components/dialog/table-dialog/**`,
  `apps/pmd-online/src/app/core/services/party/**`,
  `apps/pmd-online/src/app/core/scenes/hub-world/yard-opening-cutscene.ts`,
  `apps/pmd-online/src/app/shared/config/balance.config.ts`,
  `apps/pmd-online/public/i18n/**`.
- **Does not touch:** `floor-state.ts`, `floor-host.ts`, `floor-sync.service.ts`
  (§3.1 — the golden guards those; `SeqTable` is a sibling, not a refactor).
- **Acceptance criteria:**
  - Gummi Drop and chess playable end to end from the yard prop against an
    NPC, keyboard-only and pad-only; Concentration at three seats with two
    NPCs.
  - Two in-memory peers converge on identical hashes for every launch game
    (§9 sim); chess perft-lite matches published counts at depth 3.
  - Tickets honour `yardTicketCapPerDay` across a day-key change; NPC and
    peer rates identical.
  - Every string an i18n key in all three locales; `pnpm run
    validate:story-keys` reads the persona `keyBase` values.
  - `pnpm exec eslint .`, `tsc --noEmit -p tsconfig.app.json`, `pnpm run
    test`, `pnpm run validate:story-keys` green. Skip Playwright (fleet job).
  - Report `git status --porcelain` in the handoff.

**Doc 25's sparring lobby depends on this ticket's `SeqTable` and
`TableDialogComponent` lobby state** (seats, Ready, spectators, Start) — the
dojo reuses the lobby and replaces the game view with the arena scene
handoff. T5b should be dispatched after T4a's run, never in parallel with it.
