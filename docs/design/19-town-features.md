# 19 — The Square Remembers: town features, the charter, and shared social infrastructure

_Provenance: **written by the owner** (PR #18, 2026-09-11 — an owner-written PR body, no job-runner footer; folds in the owner's decisions of 2026-09-09). Automated jobs have since edited it in place as each part shipped._

**Status (2026-11-03): current.** The thread, the Charter and the feature
registry are built as written (`shared/config/town/town-features.ts`,
`features/story/lib/campaigns/square.campaign.ts`). §3.1's ladder is the
2026-09 recommendation; the shipped ladder and the owner's 2026-11-03 order
are in the note under it.

_Status: first pass, 2026-09-09. Umbrella for six feature documents:
[doc 22 — home building](22-home-building.md), [doc 23 — chat](23-chat.md),
[doc 24 — trading and the market](24-trading-and-market.md),
[doc 25 — the dojo and PvP](25-dojo-pvp.md), [doc 26 — minigames](26-minigames.md),
[doc 27 — fishing](27-fishing.md). This document fixes every decision that
crosses feature boundaries so the six can be built in any order by different
people without meeting. It binds to [doc 20](20-story-overhaul.md) and
[doc 21](21-progression-web.md) and never overrides them._

**The owner's ask, verbatim, so the six documents can be checked against it:**

> chat — chat bubbles over sprites, and also chat log/history in dungeon chat
> or hub world chat section in corner (consider mobile) · trading
> items/pokemon between players, a market economy (use backend to allow
> players to list items and have a money market economy), trade · pokemon
> battling friends (dungeon style format, just do a random boss room with
> maybe some randomized fairly traps/terrain in a room, then have people just
> be able to take turns in dungeon turn based tile movement system and battle
> in multiplayer, must be an option in hub world somewhere, dojo?) · decorate
> base, when walking to the left of the hub world map, it should have a new
> room with a new map … a player builds their home … visit any other player's
> homes … hello kitty island adventure style or animal crossing like … you
> don't start out with a house immediately · minigames (players online in a
> lobby should be able to interact with the same objects to trigger some kind
> of minigame events), one example is a chess board … players should know
> what features they need to unlock somehow · fishing mechanics (catch any
> water type pokemon, even legendaries … Timed event minigame … maybe all
> pokemon fished are level 5? shiny pokemon should be a chance too … very
> rare)

> These mechanics are crucial and should be integrated into the story line in
> some way. Unlocks/rpg element. … The storyline might end up changing so keep
> that in mind.

---

## §1 Three rules that bind all six features

They come from doc 21 §6 and doc 20 §6 and are restated here because every
feature below is social, and social features are where these rules get bent.

**OFF-1 — no progression gate may depend on a server answer.** Every feature
*unlock* is a local `Gate` (doc 21 §2.1) over RxDB. The dojo opens, the pond
opens, the plot is granted, the trade post opens — all of it offline. What is
*behind* the door may need a network (a market listing, a friend's house), and
then the door opens onto an authored offline face (§7), never an error.

**MP-1 — P2P may inform, never persist.** A peer's claim never writes a
permanent unlock, key, token, roster entry, item or Poké into your save. This
is decisive for three features: chat is ephemeral by construction; dojo and
minigame *results* never touch progression (§5); item and Pokémon transfer
goes through the server or does not happen (doc 24). Live visiting a home is
fine (rendering someone's claimed layout is "inform"); a peer handing you a
sofa is not.

**MP-2 — nothing story-load-bearing lives only in a networked feature.** The
`square` thread (§3) completes solo. A player who never signs in and never
shares a party code still remembers the whole Square back into existence.

Two more rules from doc 21 §4.1 apply verbatim: **no gate may have a daily
interaction as its only path**, and **no daily interaction may be missable**.

---

## §2 The fiction: the Square remembers

Doc 20's premise makes the six features narratively free. Things that are
forgotten go gray; things that are remembered come back toward the lamp. The
guild keeps a lamp lit; the player is the first person in years the town has
*watched* keep it lit. So Pokémon Square — today a row of stations with faces
on them — has *places it has forgotten it had*: a pond with a fisher who lost
his lines, a dojo whose master wandered off, a post office whose regulations
outlived its postmaster, a playing yard, and the row of plots along the west
road where teams used to live. Each feature is one of those places coming
back. The player does not *build* the town's features; the town *remembers*
them because the player is there.

This is the `square` thread ("The Square Remembers"), a doc 21 §2.3 thread
with its own flag namespace `square.*`, its own anchors, and no spine
dependency. **It is a side thread.** The spine never reads `square.*`; the
square reads spine beats only as *recommended anchors* (§3), and every anchor
is data in one config module, so the story team can move a feature earlier or
later without touching feature code. That is the whole answer to "the
storyline might end up changing".

### 2.1 The charter — how players know what to unlock

Doc 20 §4.1 gives Ampharos one want: the guild's founding ledger, which
Kangaskhan has and says she hasn't. The ledger is the **Town Charter**: the
guild's original list of the places a Lampkeepers' town keeps lit. Recovering
it is the thread's first beat (`square.charter`) and it does two things:

1. **The Charter page** opens in the Team Log (doc 14 §2 item 8, doc 20 §7's
   "What the town thinks" page is its sibling). It lists every town feature
   with its state — *Remembered* / *Forgotten* — and, for each forgotten one,
   the hint line from the NPC who would know, in that NPC's register:
   "Whiscash says the pond is 'resting'. He said it the way you say it about
   a relative." The page is the discoverability answer the owner asked for,
   and it is text, so it is accessible and localizable.
2. **Forgotten places are visible in the hub** as gray props (a boarded
   dojo door, a pond with no fisher, an overgrown plot) with a walk-up
   interaction that plays the *closed* line of the three-state station
   pattern (`hub-world.scene.ts` `openGuildStation`: closed line → unlock
   scene → standing line). A locked feature is never a hidden row; it is a
   place you can stand in front of. Locked state is conveyed by text and a
   prop, never by a dimmed color alone (WCAG 1.4.1).

The board announces each remembering as a notice (doc 13 §7, doc 20 §5's
letters column): "The pond has a fisher again. He would like it known that he
was always there. — W." Announcements are A-tier, free, and mean the player
is never told about a feature by a tooltip.

---

## §3 The feature registry and the unlock ladder

One config module, sibling to `story-quests.ts`:

```ts
// shared/config/town/town-features.ts
export type TownFeatureId =
  | 'chat' | 'pond' | 'plot' | 'yard' | 'dojo' | 'post';

export interface TownFeatureDef {
  id: TownFeatureId;
  /** hub StationKey this feature adds (or extends), if any */
  station?: string;
  /** doc 21 §2.1 Gate — evaluated locally, never against the network */
  unlock: Gate;
  /** the `square.*` beat that flips when the unlock scene has played */
  beat: string;
  /** i18n base: `.hint` (Charter line while forgotten), `.closed` (walk-up line), `.notice` (board) */
  keyBase: string;
  /** NPC who owns the hint line, from doc 20 §4 */
  keeper: string;
  /** the second, non-daily, non-network path to the same unlock (doc 21 §4.1) */
  slowPath: Gate;
}
```

`FeatureGateService.isRemembered(id)` evaluates `unlock` with the doc 21 Gate
evaluator. Doc 21's M-B milestone owns that evaluator; if M-B has not landed
when the first feature ships, the foundation ticket (§9, T0) delivers
`shared/lib/progression-gate/gate.ts` with the `beat` / `cleared` / `rank` /
`all` / `any` kinds and M-B extends it rather than writing a second one.

### 3.1 The ladder (recommended anchors — data, not law)

| # | Feature | Station | Keeper | Recommended `unlock` | Slow path | Doc |
|---|---|---|---|---|---|---|
| 0 | **Charter** (the ledger; Team Log page; Team Talk badge) | `guild` | Ampharos / Kangaskhan | `beat act1.guild-induction` then a short E scene at storage | — (it is the root) | §2.1 |
| 1 | **Chat** — Team Talk | (HUD) | Ampharos | same beat as the charter: the badge is what lets Lampkeepers talk to each other | — | 23 |
| 2 | **Pond** — Whiscash Pond, fishing | `pond` | Whiscash | `all[beat act1.first-graypatch, cleared tiny-woods ×2]` — the second visit to Tiny Woods finds his Old Rod (doc 21 §2.4b revisit economy) | `rank ≥ 2` | 27 |
| 3 | **Plot** — the west road, home building | `plot` (hub west exit) | Persian | `beat square.charter` + a Persian scene: the guild bunk is full, here is a tent and a loan | `rank ≥ 2` | 22 |
| 4 | **Yard** — the Play Yard, minigame tables | `yard` | Munchlax | doc 21 §4: Munchlax's RPS 5-day streak key | `token acorn ×5` | 26 |
| 5 | **Dojo** — Marowak Dojo, solo mazes then sparring | `dojo` | Marowak | `beat act1.lugia` (Act 1 complete) + Marowak appears as a doc 20 §8 *regular* visitor first, then stays after his maze is cleared | `rank ≥ 3` | 25 |
| 6 | **Post** — Pelipper's Trade Post: market, parcels, mail | `post` | Pelipper | `rank ≥ 2` (first rank-up) — the market itself additionally needs sign-in (§4) | `cleared tiny-woods ×3` (Pelipper counts deliveries) | 24 |

Reading the table: every row has a *story* path and a *rank* path (doc 21
§4.1), every gate is local (OFF-1), and every anchor names a beat that already
exists in Act 1 or a doc 21 primitive (tokens, repeat-clears, rank). The story
team may re-anchor any row by editing `unlock` alone. **The anchors above are
the recommendation this document argues for**, on one principle: the features
should arrive across Act 1 and the first rank band, because they are the
game's reason to stay in town, and a town with no reason to stay in it is a
loading screen between dungeons.

> **The order, decided 2026-11-03 (owner, answering doc 61 §4.4 question
> 5).** The Square Remembers plays in the campaign registry's order: the
> charter, then the chat badge and the plot, then the pond (after Frosty
> Forest), then the yard (after Mt. Thunder), then the post. That is what
> `square.campaign.ts` declares. The feature ledger in `town-features.ts`
> still disagrees and needs a code change to match: it opens chat on the
> guild induction alone (before the charter), the pond on the first
> graypatch plus Tiny Woods (no charter, no Frosty Forest), the plot on the
> charter plus rank tier 3 and the post on the charter plus rank tier 4. The
> guild desk also hands the chat badge over straight after the induction
> (`guildBeatWithoutDirector` in `hub-world.scene.ts`, "Kept until the owner
> says which order is meant"). Doc 61 §3.1 has the full list. The dojo (Act 1 finished) and the café (charter plus Tiny
> Woods) are not in the owner's list and keep their gates.
>
> **The pond also waits for its door (R76, 2026-11-28).** `square.pond`
> requires the charter, Frosty Forest AND the pond's own door (its
> `town-features.ts` row: the first graypatch plus Tiny Woods, or Bronze
> rank), so the square never nudges a player toward a pond that is still
> shut. On the line that puts the pond after the first graypatch (A1-5) and
> still before the yard, so the order above is unchanged.
> `square-doors.spec.ts` holds the pond, yard and chat beats to their doors.

### 3.2 Upgrades inside a feature are also gates

Rods (doc 27), house tiers (doc 22), dojo rulesets (doc 25), yard tables
(doc 26) and market stall size (doc 24) are each a small ladder of their own,
declared in that feature's config as `Gate`s and shown on the Charter page
under the feature. The Kubfu/Urshifu dojo arc from doc 13 §6 (dungeons
84–85) becomes the dojo's *grandmaster* tier, not its unlock.

---

## §4 Identity, sign-in, and the two social layers

There are two social layers and they must not be confused:

| Layer | Transport | Who you meet | Identity | Works for guests | Persists |
|---|---|---|---|---|---|
| **Party** (shipped) | Trystero room `party-<code>` | people who typed your 6-char code | `profile.teamName` + Trystero `selfId` (per page load) | yes | nothing |
| **Account** (new) | api-time `pmd/*` routes | any signed-in player | `User.id` → a public **player card** | no | server rows |

The party layer carries chat, live visits, sparring and minigame tables. The
account layer carries the market, parcels, the home directory and friends.
Doc 20 §6's negative list stands: **no shared persistent town, no global
lobby.** A global Trystero room is a full WebRTC mesh and falls over past
about eight peers; a server-relayed global chat is a moderation surface this
project cannot staff (doc 20 §6, "on the closed vocabulary"). What a player
gets instead is a town *populated by other people's choices*: the market's
listings, the home directory, the fishing records, the lantern wall.

**Player card** — `GET /api/pmd/players/:id` and `GET /api/pmd/players/me`:
`{ id, teamName, leaderSpecies, leaderShiny, rankTier, homeId?, friendCode }`,
derived from the latest `PmdSave` blob on read (no new columns; a small
projection). Every server-side social surface names players through it, so a
name is always the synced team name and never free text. **Friend code** is
a stable 8-character code derived from `User.id` with a keyed hash; it is what
players exchange out of band to add each other, exactly as party codes are
exchanged today.

> Owner decision (2026-09-28): the player card and friend code (with the
> friends list below) are **parked** — not now, stability first.

**The Guild Register** — the owner's verified/unverified split
([doc 28](28-guild-register.md)): a *registered* Pokémon or item is a
server-authoritative record (starters, partners, raid prizes, vault goods);
everything else stays client-authoritative. Only registered goods trade
(doc 24) and only registered Pokémon spar (doc 25); the seal badge marks
them; the roster is capped at 1,000 with a *Set free* action; every roster
and server list is paged (doc 28 §7).

**Friends** — `pmd_friend (user, friend, status: pending|accepted)`, mutual on
accept, `GET/POST /api/pmd/friends`. Friends are optional sugar over codes:
the home directory, parcels and trade offers all accept a friend code
directly; the friends list just remembers them. Guests have no friends list
and are told so in one authored line.

**Friend plots (ticket #2018 design).** The friend routes above must support
listing friends, requesting and accepting mutual friendship, and removing
it; removal by either side evicts the associated deeds under
[doc 22 §6.4](22-home-building.md#64-friend-plots--ticket-2018-design).
The **Friends** tab includes **My deeds**: the player's at most three deeds,
with the host, slot and decoration permission, plus **Visit**, **Pack up**
and **Give up deed**. Visit arrives at the player's sign (also reachable
through the world map's `home` path or a party invite). A private home blocks
Visit, but Pack up and Give up deed remain available without entering it.
The server's deeds determine the furniture loan, so deleting a deed returns
the items; refund the local Poké price only when the host caused eviction.
This records the friend-plot design without claiming the parked friend UI or
routes above have shipped. Doc 22 owns slot limits, permissions and the one
MP-1 exception: deed holders write their own plot through api-time, never
the host's save.

**Sign-in gating** is the bulletin-board pattern (`signedIn` signal, one
authored "sign in to …" affordance), never a modal on the critical path. A
guest reaching the Trade Post can still read the market and post nothing.

---

## §5 Authority buckets per feature

Doc 10 §2.1's checklist, filled in once so no feature document has to
re-argue it. "Local" means RxDB write, bucket 1/2; "P2P" means the shipped
intent → host → event log; "server" means an api-time route with its own row.

| Feature | Live state | Authority | Durable result | Authority | Notes |
|---|---|---|---|---|---|
| Chat | messages, bubbles | P2P, owner-authoritative per message | none — chat is never saved | — | local mute/block only; §6 |
| Fishing | cast, bite, reel | local (player-local RNG is correct here — bystanders see a splash) | roster entry, fishing log | local | bucket 2 like recruitment |
| Home | your layout | local | `pmdHome` doc; server snapshot copy for async visits | local; server mirror is read-only for others | MP-1: visitors render; own friend-plot writes use api-time (doc 22 §6.4), never the host's save |
| Minigames | the table (board, turn, clock) | P2P, host-arbitrated deterministic reducer | records, yard tickets | local, **capped per day key**, cosmetic only | §5.1 |
| Dojo (solo) | the maze | local | dojo record, dojo tickets | local | the RPG-reward path |
| Dojo (sparring) | the match | P2P, host-arbitrated; peer damage owner-authoritative as today | sparring record | local, capped, cosmetic | §5.1 |
| Market | the **Post Vault** (server-authoritative items, Pokémon, Poké), listings, ledger | **server** — nothing from the local save ever enters it | vault goods may be **withdrawn** to the local save, one way | server row → applied locally on withdrawal; never the reverse | doc 24 §2–§3 |
| Direct trade | offer/accept | server (async parcel) | as market | server | live P2P is a *negotiation UI* at most; settlement is always server |

**Two rows in doc 20 §6's negative list are revisited here by owner direction,
and the revision is narrower than it looks.** "Cross-player economy" was
rejected there as needing an authoritative *game* server. The market in
doc 24 needs no game server: it is a set of transactional rows on api-time,
the same class of thing as rescue jobs and daily claims, with no real-time
arbitration and no world state. **The owner decided on 2026-09-09 that the
market is server-authoritative outright:** everything the market touches
lives in a server-side *vault* the server mints and moves itself, and the
client-authoritative save — items, Pokémon, Poké — can never be listed,
traded or deposited. Vault goods can be withdrawn *into* the save (one-way),
never the reverse, so a forged save buys nothing. Doc 24 §2 carries the
model and the safeguard checklist. "Free text" was rejected for the lantern
wall; §6 below keeps that rejection for everything world-visible and admits
free text only inside a party (owner-confirmed the same day, no filter yet).

### 5.1 Why P2P results are cosmetic, and what "cosmetic" still buys

A sparring win or a chess win is a claim two peers made together, and MP-1
forbids a claim from writing progression. So competitive results are
**records** (win counts, best times, a titles line on the player card that
says "claimed", never "verified") plus **tickets** — a per-feature token
(`dojo-ticket`, `yard-ticket`) that is *also* earned, at the same rate, by
the solo path against NPCs. Tickets buy that feature's cosmetics (furniture,
titles, a rod skin) at its prize wall. The cap is per day key and identical
for solo and multiplayer, so there is nothing to gain by colluding, and an
offline player is never behind. Ranked ladders would need server arbitration
of P2P results, which this project does not have; **there is no ranked mode**
and the documents say so rather than hinting at one.

---

## §6 Text, children, and moderation — decided once

Doc 20 §6 rejected free text on the lantern wall because the project has no
moderation system, no reporting flow and no staff. Chat is free text by
nature, so the decision has to be made rather than avoided:

1. **Quick Chat is universal** — a closed, keyed vocabulary of ~60 phrases
   (`story.quickchat.*`: "Follow me", "Wait", "Stairs here", "Nice catch",
   "Good game", "Sorry!") plus the existing move-flourish emotes. It works
   everywhere party presence works, on every input world, in every locale,
   and it is the *only* chat a player sees until they opt in.
2. **Team Talk (free text) is party-scoped.** A party is people who
   exchanged a 6-character code out of band — the consent boundary the game
   already has, and **the owner confirmed on 2026-09-09 that this scoping is
   the safeguard**: Team Talk is on whenever you are in a party, with a
   per-profile switch to turn it off, and **no word filter for now** (doc 23
   §7 keeps the filter's shape as a later content change). It is never
   persisted (no history beyond the session, no server copy) and never
   rendered to anyone outside the party.
3. **Mute is one tap** and local (`pmdTownRecords.mutedPeers` by team name +
   hash, because `selfId` is per page load). A muted peer's bubbles and log
   lines are dropped; their quick chat still shows as glyphs.
4. **Every server-side name is the synced team name**, and market listings
   carry no free text at all (item id, qty, price).

Everything above is stated in doc 23 with the UI; this section exists so the
market, homes and dojo documents can say "no free text, see doc 19 §6" and be
done.

---

## §7 Offline faces (MP-3), one row per feature

Each networked door opens onto something authored, not a spinner.

| Feature | Offline / solo face |
|---|---|
| Chat | Quick chat still works with any party peers reachable; with no party, the chat corner shows the message log alone and the input is absent, not disabled |
| Pond | fully local; the daily *contest species* comes from the same day-key function as the daily visitor, so it is identical offline |
| Plot | fully local; the directory tab reads "The road is quiet today." and shows the three authored *model homes* (which double as the tutorial) |
| Yard | every table plays against an NPC (Munchlax, and the doc 20 cast at their own tables) with the same ticket rate |
| Dojo | solo mazes are the primary path and the only RPG-reward path; the Spar tab shows the local spar record (doc 25 §4.6) |
| Post | the market tab reads a cached copy if there is one, else Pelipper's authored "the courier is delayed" line; parcels queue locally and send on the next successful sync; **selling and buying are never simulated offline** (a sale that evaporates is worse than no sale, per the coin-flip precedent in ticket #153) |

---

## §8 Shared infrastructure the six features stand on

Built once, in the foundation ticket or the first feature that needs it;
named here so no two features build it twice.

**Client**

- `shared/config/town/town-features.ts` + `FeatureGateService` + the Gate evaluator (§3).
- **Team Log** with the **Charter** page (this document) and doc 20's "What the town thinks" page. One dialog, tabbed like the bulletin board.
- The **locked-place** hub pattern: a `forgotten` variant of `HubStation` that draws a gray prop and plays `<keyBase>.closed` on interact.
- RxDB `pmdTownRecords` (one optional-field doc, identity migration): fishing log, dojo and yard records, tickets, unlocked quick-chat phrases, muted peers, chat opt-in. RxDB `pmdHome` is its own collection (doc 22) because it is large and written often.
- Save blob: `home?` and `townRecords?` as optional fields in `PmdSaveBlobSchema`, **after** doc 21's M-A lands (M-A is the blocking prerequisite for every persistent mechanism in docs 20–27; it is filed as its own ticket).
- A **new `PresenceLocation`** set: `'hub' | 'dungeon' | 'plot' | 'yard' | 'dojo'`, so hub ghosts do not render in the wrong scene and the party sidebar can say where a teammate is.
- A **P2P "table" protocol** (doc 26 §3): seats, spectators, a seq'd deterministic reducer, resign, clock, snapshot — lifted from `FloorHost`/`floor-state.ts` and shared by minigames and the sparring lobby.

**Server (api-time `pmd` module, one migration per ticket, operator-run)**

| Entity | Used by |
|---|---|
| `pmd_friend` | §4 |
| `pmd_home_snapshot` (user unique, layout jsonb, visibility, updatedAt) | doc 22 §6 |
| `pmd_registered_pokemon`, `pmd_raid_claim` | doc 28 (also doc 24's vault Pokémon, doc 25's attestation) |
| `pmd_market_listing`, `pmd_vault_item`, `pmd_vault_wallet`, `pmd_vault_ledger`, `pmd_parcel`, `pmd_import_stock` | doc 24 |
| player card | projection over `PmdSave`, no entity |

Two things doc 09 §3 did not have to worry about and these features do:

- **Throttling.** The `pmd` controller applies no throttler today (`PUT /pmd/save` is unlimited per user). Every social route adds a named `UserThrottlerGuard` limit; the market ones are the strictest (doc 24 §5).
- **`@Public()` content routes.** Doc 21 §4.2's fix (`board`/`raid`/`day`) extends to the home directory's read side and the market's read side, so guests can browse.

**Assets** — the honest cost, per doc 21 §5: the CDN's 145 dungeon atlases, 950 sprites and 89 `objects/` PNGs contain **no furniture, no fishing rod, no chessboard, no dojo mats**. Doc 22 §8 carries the furniture pipeline (it dominates the schedule); docs 25–27 are designed to need at most a handful of props each and to ship with placeholder primitives behind a `?debug`-visible label, the way the guild interior once did (it plays in a hosted Explorers painting since 2026-11-18). Music already exists for all of it: `blue_rescue_team/1-10-rescue-team-base` (home), `1-24-makuhita-dojo` (dojo), the `friend-area-pond` line (pond).

---

## §9 Build order and ticket map

Milestones are prefixed **T** to stay clear of doc 21's M-x line. Each is one
agent-sized ticket unless marked. Dependencies name the *design* reason, not
just the file collision.

| # | Milestone | Size | Lands | Needs |
|---|---|---|---|---|
| **T0** | **Charter & feature ledger** | M | `town-features.ts`, Gate evaluator, `FeatureGateService`, Team Log dialog with the Charter page, forgotten-place hub pattern, `pmdTownRecords`, the `square.charter` scene (Ampharos ↔ Kangaskhan, doc 20 register), board notice kind | — |
| **T1** | **Chat** (doc 23) | M | `chat` Trystero action, bubbles on hub and dungeon sprites, corner log with mobile deck, Quick Chat wheel, Team Talk on in a party + mute | T0 for the badge gate (can ship behind a flag before it) |
| **T2a** | **The west road** (doc 22 §2–3) | M | hub west-edge exit, `PlotScene` with a Tiled map from the hub tileset, tent → return, `plot` presence location, Persian's plot scene | T0 |
| **T2b** | **Placement & furniture** (doc 22 §4–5) | L | `pmdHome`, furniture item category + registry, placement editor (keyboard/pad/touch), wallpaper/floor layers, Kecleon *wares* stock | T2a |
| **T2c** | **Visiting** (doc 22 §6) | M+S | live visits over the party layer; async visits via `pmd_home_snapshot` + directory (api-time half is its own ticket, migration operator-run) | T2b, M-A, contracts fields |
| **T3** | **Fishing** (doc 27) | M | pond station, rods, the cast/bite/reel minigame with adjustable timing, species pools from `@pkmn/dex`, shiny odds, fishing log, contest day key | T0 |
| **T4** | **Play Yard & tables** (doc 26) | L | table protocol, chess + two more tables, NPC opponents, yard tickets and prize wall, tables as home furniture | T0, T1 (shares the party service), T2b for placing tables at home |
| **T5a** | **Dojo, solo** (doc 25 §2–3) | M | dojo station, arena builder with seeded fair terrain and traps, NPC teams (Team Alakazam and the doc 20 cast), dojo tickets | T0 |
| **T5b** | **Sparring** (doc 25 §4–6) | L | hostility map, `peersInDanger` for peers, `peerFainted` + match result events, rulesets (level sync), spectators | T5a, T4's table protocol for the lobby |
| **T6a** | **Trade Post, server** (doc 24 §3–5) | L | entities, escrow transaction, ledger, listing/buy/cancel/collect routes, parcels, throttles, admin audit view | M-A; migration operator-run |
| **T6b** | **Trade Post, client** (doc 24 §6–7) | L | post station, market browse/list/buy, parcels, direct trade offers, tradeable flags in the item registry, roster removal | T6a, T0 |

**Recommended order:** T0 → T1 → T3 → T2a → T2b → T4 → T5a → **T7a → T7b**
→ T5b → T2c → T6a → T6b. The register precedes sparring (it decides who may
spar) and the market (its Pokémon table is the register). Chat and fishing first because they are the cheapest and they
change how the town *feels* immediately; the plot next because it is the
owner's centerpiece; the market last because it carries the most risk (a
backend, an economy, and the M-A prerequisite) and because it is worth more
once there are homes and catches to trade.

**Doc 21 prerequisites this order assumes:** M-A (save-contract repair)
before T2c and T6; M-F (`GET pmd/day`) before the fishing contest and the RPS
key, both of which fall back to the local day key identically.

---

## §10 Testing, in one place

- Every `Gate` in `town-features.ts` is evaluated in a spec against a v1
  save, a fresh save and a save with the anchor beat — and **a save that has
  the feature unlocked keeps it when the anchor moves** (grandfathering,
  doc 21 §3.5's rule applied to features).
- The Charter page renders every feature in both states from config alone
  (no feature code imported), so a new feature cannot be invisible.
- P2P features extend `floor-sim.spec.ts`'s in-memory two-peer pattern:
  chat ordering, table reducer determinism, sparring result agreement.
- Server features get the `claimDaily` treatment: unique constraints, the
  race re-read, and a spec per route that proves a client cannot spend what
  it does not hold in escrow (doc 24 §5).
- Fishing rolls consume exactly one seeded draw per roll and the shiny rate
  is asserted statistically in a spec with a fixed seed.
- Offline: every row in §7 has an airplane-mode e2e case; the Playwright
  suite runs at deploy time, not in automated jobs.
- Accessibility: each feature document ends with a WCAG 2.2 AA list; the
  cross-cutting ones are keyboard + gamepad + touch parity on every new
  surface, live-region announcements for every result, adjustable or absent
  time limits (2.2.1), and no information carried by color alone.

## Definition of done (umbrella)

- [x] `town-features.ts` + `FeatureGateService` + Gate evaluator, with the ladder in §3.1 as data — shipped (`shared/config/town/town-features.ts`, `town-features.spec.ts`, `progression/gate.ts`, `offline-gates.spec.ts`)
- [x] Team Log dialog with the Charter page; forgotten-place hub props with closed lines — shipped (`team-log-dialog.component.ts:81,386`; forgotten tint `district.scene.ts:880-918`, closed line `hub-world.scene.ts:607`)
- [x] `square.charter` scene shipped and i18n-keyed in en/es/ja; `validate-story-keys` reads `keyBase` values — shipped (`charter-cutscene.ts:80`, played from `hub-world.scene.ts:1966`; `story.square.charter.*` in all three packs; `scripts/validate-story-keys.ts:182-190`)
- [x] `pmdTownRecords` collection; save-blob fields added after M-A — both shipped (`database.schema.ts:692`; `townRecords` in `libs/pmd-shared/pmd-contracts/src/save-schema.ts:233`)
- [x] `PresenceLocation` extended; party sidebar names the location — shipped; the filter is the generic `peersIn(location)`
- [ ] Player card + friend code routes; friends entity — **not built** (no `PlayerCardService` anywhere in the client as of 2026-09-21) — **parked by the owner (2026-09-28): not now, stability first**
- [ ] Every feature document's offline face implemented, not just handled
- [ ] No feature writes progression from a P2P claim (spec-enforced where a reducer exists)
- [ ] WCAG 2.2 AA on every new surface, all three input worlds

## Open items

- none (proposed as a fleet ticket by job 10667) Match the feature ledger
  to the owner's 2026-11-03 order (§3.1's note, doc 68 §0): charter, then
  the chat badge and the plot, then the pond, the yard and the post. In
  `town-features.ts` chat still opens on the guild induction alone, the plot
  on the charter plus rank tier 3 and the post on the charter plus rank tier
  4, and the guild desk still hands the chat badge over straight after the
  induction (`guildBeatWithoutDirector`). The yard's row and the pond's
  campaign beat (R76) already follow the order.
- #4541 done: the player card and Add friend (doc 50 §8). The Definition of
  done box above, written 2026-09-28 when the owner parked it, predates them.
- none (owned by doc 21 §7 row M-E) The pond's recommended anchor wants
  Tiny Woods cleared twice (§3.1 row 2); clear counts are not persisted
  until the revisit economy lands, so the shipped row reads one clear.
- none (proposed as a fleet ticket by job 10667) Check the umbrella's last
  three Definition of done boxes and tick or ticket each: every feature's
  §7 offline face implemented, no feature writing progression from a P2P
  claim (spec-enforced where a reducer exists), and WCAG 2.2 AA on every new
  surface in all three input worlds. Nobody has checked them since the
  boxes were written.
