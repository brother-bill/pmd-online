# 28 — The Guild Register: verified Pokémon and items, the roster cap, pagination

_Provenance: **written by the owner** (PR #18, 2026-09-11, from the owner's decisions of the same day). Fleet jobs have since edited it in place as each part shipped._

_Status: first pass, 2026-09-09, from the owner's decisions of the same day.
Binds [doc 24](24-trading-and-market.md) (only registered goods trade),
[doc 25](25-dojo-pvp.md) (only registered Pokémon spar) and the umbrella
[doc 19](19-town-features.md) §4–§5. Persistence stays split exactly as
doc 09 says — with one carve-out this document defines: **a verified record
is server-authoritative, and the client-authoritative assumption stops at
its edge.**_

**The owner's words:**

> A server minted pokemon is one that comes from an official raid, or starter
> pokemon/personality quiz pokemon. any other pokemon is unverified, and we
> can later add a way for users to verify their client side pokemon based on
> certain criteria. We need to make this fair for all players. Our assumption
> about client authoritative shouldn't apply to verified items/pokemon. An
> unverified item can't be placed on the market. Verified pokemon get a
> badge/status icon, and they are the only ones that can be used for battles
> with other players. Need to set a cap of number of pokemon a player can
> have. Let's make it 1,000 max per player. Need to set pokemon free to make
> space for more. We should paginate the pokemon pages too.

---

## §1 Fiction: Form 4-B

Chansey runs the team desk and wants exactly one thing (doc 20 §4.1): your
paperwork, correct. The **Guild Register** is that paperwork made real. A
Pokémon on the register is *registered*: the guild vouched for where it came
from, its name is on the charter roll, and the guild's seal sits on its card.
Anything else on your team is *unregistered* — Chansey is not saying it is
not yours; she is saying she has no form for it, and *"the mats don't take
unfiled fighters, dear. Nothing personal. It's regulation."*

That is the whole fiction, and it maps one-to-one onto the mechanism: the
register is a server-held roll; the seal is a badge; the dojo's sparring
mats and Pelipper's Post accept only sealed cards. The Register page lives at
Chansey's desk, next to the team card, and the Town Charter (doc 19 §2.1)
lists it as the sixth thing the guild keeps.

---

## §2 What "verified" means, precisely

| | **Unregistered** (today's everything) | **Registered** |
|---|---|---|
| Record of identity | roster entry in RxDB (`PmdRosterEntry`, id `${slug}-${Date.now()}`) | **`pmd_registered_pokemon` row on api-time**, server uuid, immutable facts |
| Authority over identity (species, shiny, gender, origin) | client | **server** — the row is created only by a server code path (§3) and never from a client payload |
| Authority over gameplay state (level, xp, moves, PP, IQ, held item, stat boosts) | client | client, **mirrored on sync** and hashed into the attestation (§5) so peers and the market see one consistent version |
| Can be listed / parcelled (doc 24) | never | yes — the vault's Pokémon rows *are* register rows with `holder = vault` |
| Can spar against other players (doc 25) | never | yes, and only these |
| Can be used solo (dungeons, dojo mazes, home, fishing) | yes | yes |
| Badge | none | the guild seal on every card and list row, plus the text label "Registered" |
| Set free | client delete | client delete **and** the server row moves to `released` (final) |

The line the owner drew is kept exactly: the client-authoritative rule
(doc 09 §2) still governs every unregistered thing and every *gameplay
stat*; it does **not** govern the identity of a registered Pokémon or item,
which the server holds and the client only mirrors.

**Items.** The same split already exists for items in doc 24: a *registered
item* is a `pmd_vault_item` row. Unregistered items (bag, storage, loot,
catches, wares) can never be listed. There is no item badge in the bag — the
Vault tab *is* the badge — because bag items are stackable and anonymous; a
registered item is a vault row until withdrawn, at which point it becomes an
ordinary, unregistered stack (doc 24 §2.4, the one-way door).

---

## §3 Sources: how a Pokémon becomes registered

Every register row carries `origin` and `provenance` (doc 24 §3.1's shape).
At launch there are exactly three mint paths, and each is a server event the
server already witnesses or can be made to witness cheaply:

| Origin | Event | Server side today | Change |
|---|---|---|---|
| `starter` | The personality quiz's starter (`SaveService.completeQuiz`, `save.service.ts:86`, stamps `heroRosterId`) | none — the quiz is client-only | `POST /pmd/registry/starter { nature, species }` on quiz completion; server validates `species` against the shared quiz result table for `nature` (the pairs already live in the quiz config; move the table to `libs/pmd-contracts`), mints one row. **Retakes** (doc 08 §6, unlimited) mint too, capped at **one registered starter per nature** (16) so a retake loop cannot farm the roll |
| `partner` | The partner pick after the first quiz (`recruitPartner`, `:103`, stamps `partnerRosterId`) | none | same route with `kind: 'partner'`; exactly one per account, species validated against `PARTNER_CANDIDATES` (also to contracts) |
| `raid` | The weekly raid prize (`dungeon.scene.ts:3272-3308`, `hasClaimedRaid`/`markRaidClaimed` on `storyFlags`) | none — the claim is a client flag | the `PmdRaidClaim { user, weekKey }` row doc 24 §2.3 proposes; `POST /pmd/raid/claim` mints the prize Pokémon as a register row (species/shiny per the shared `raid-gen` table for that week — the server rolls shiny itself, `raidShinyChance` moves to the server side of the table) |
| `vault` | Market buy / parcel accept | doc 24 | the row changes `holder`, never identity |
| `recruit` | A dungeon recruit that passes the **field report** (§3.1) | none — recruitment is owner-authoritative on the client | `POST /pmd/registry/run/start` + `/run/end` with the run manifest; the server checks the recruit against that dungeon's spawn set and caps the rate |
| `event` | later: festival drops, "Wonder Mail" eggs | — | authored server events |

**What the server can and cannot vouch for, stated plainly.** For all three
launch origins the *species and shiny* are server-decided or server-checked
against a shared deterministic table, so identity is genuinely
server-authoritative. The *claim that the event happened* is a client call in
the quiz and raid cases (the quiz has no server side; the raid clear is
asserted). Both are bounded by uniqueness rows (one partner, sixteen starters,
one raid claim per week), so the worst a forged client can do is register the
same small set of Pokémon an honest player registers — it cannot mint a
legendary it did not earn, because the table for that week or nature decides
the species, not the payload. That is the fairness property that matters.

### 3.1 The field report: verifying dungeon recruits (owner's idea, 2026-09-09)

> "when in a dungeon and leaving it, if a pokemon recruited in that players
> party for that run, is not part of the dungeon they are in, then its not
> possible for them to have obtained that pokemon. In that case, they stay
> unverified."

Chansey's *field report* turns that into a launch-scope mint path. A run is
reported twice:

1. **Run start** — `POST /pmd/registry/run/start { runId (client uuid),
   dungeonId, seed, floorCount, partyIds[] }` when the player enters a
   dungeon signed in. The server stores `PmdRunReport { user, runId,
   dungeonId, seed, startedAt, partyIds, status: open }`. Offline or guest:
   no report, no verification, the run plays exactly as today.
2. **Run end** — `POST /pmd/registry/run/end { runId, outcome, floorReached,
   recruits: [{ rosterId, species, dexNo, level, floor, shiny }] }` on clear,
   collapse or escape. The server validates each recruit and mints a register
   row with `origin: 'recruit'` for each one that passes; the rest stay
   unregistered (nothing is deleted — the owner's rule is "they stay
   unverified", not "they are confiscated").

**The checks, in order, all against tables the server holds:**

| Check | Source | Fails when |
|---|---|---|
| Species can appear in that dungeon | a generated `dungeon-spawn-sets.generated.ts` in `libs/pmd-contracts` (**not built as of 2026-09-21** — the package has no spawn-set file; the client's `dungeon-spawn-tables.generated.ts` is still the only copy) — one `Set<dexNo>` per dungeon id derived from `DUNGEON_SPAWN_TABLES` (the 30k-line client table stays client-side; the set is ~104 lines) plus each dungeon's boss species for recruit-on-revisit (doc 03) | the species is not in the set — "not part of the dungeon" |
| Floor is inside the run | `floorReached ≤ floorCount` from the registry (`floors` per doc 21) and `recruit.floor ≤ floorReached` | a recruit from floor 12 of a 5-floor dungeon |
| Level is in the dungeon's band | `dungeonLevel(def) ± recruitLevelBand` (`recruitment.ts:44-50` moved to contracts as pure math) | a level-70 recruit from Tiny Woods |
| Shiny is possible | `shinySpawnChance > 0` for the dungeon (always true today) and ≤ `maxShinyRecruitsPerDay` (1) | a third shiny this week |
| Rate | ≤ `maxRecruitsPerRun` (3), ≤ `maxRecruitsPerDay` (8), one report per `runId`, `runId` unique per user | a report claiming eight recruits |
| Timing | `endedAt − startedAt ≥ floorReached × minSecondsPerFloor` (15 s) and ≤ 12 h | a "cleared 20 floors in 40 seconds" report |
| Duplicates | `rosterId` not already registered; the Pokémon is in the *end* party or storage list | the same recruit reported twice |

A recruit that fails any check is left unregistered **and the report is
kept** with the failing check named. Impossible claims (species not in the
set, floor beyond the dungeon) increment `PmdMarketStanding.impossibleReports`;
the admin audit lists them; nothing automatic happens below a threshold, and
above it the account's *register* is frozen — solo play is untouched (doc 19
§1, the game is never blocked). That is the owner's "they likely changed their
client save" read, kept as evidence rather than as punishment.

**What this can and cannot vouch for.** The server never sees the fight, so a
recruit is still a client claim — but it is a claim constrained to *exactly
what an honest player could have done in that dungeon at that rate*. A cheater
who edits their save gains a Pokémon an honest grinder could have recruited
anyway, at most three per run and eight per day, and the ledger shows the
report. The multiplayer wrinkle is stated: in a party run the recruiter is
whichever client rolled the KO (`recruitment.ts:5-13`), so each client files
its own report; the host's `RunStartPayload.runSeed` is the shared seed and
appears in every report, which is how two members' reports for one run are
tied together in the audit.

**Client side.** `RegistryService.reportRunStart/End` are fire-and-queue like
every other registry call (§9): offline, the report is queued and replayed;
a replay after the day key has moved still counts against the day it was
*played* (the server trusts `startedAt` within a 48 h window, else rejects
the report and the recruits stay unregistered — the honest cost of playing
offline for two days).

**Registration of existing client Pokémon (later, owner-flagged).** The
owner wants a path for unregistered Pokémon to earn the seal "based on
certain criteria". The criteria are a design decision for that ticket; the
shape proposed here so the register is built to receive it:

- the Pokémon's roster entry has appeared in **N consecutive synced
  snapshots spanning ≥ D days** with a monotonic level history and a species
  consistent with a cleared dungeon's spawn table (`DUNGEON_SPAWN_TABLES`) or
  a fishing pool (doc 27) — the server reads the snapshots it already stores
  (`PmdSave.blob`/`previousBlob`);
- a registration **fee** paid in vault Poké (a sink, and a rate limit);
- a per-day-key cap on registrations;
- Chansey files it: `POST /pmd/registry/file { rosterId }` → the row is
  created with `origin: 'filed'` and the *audited* provenance attached.

This is "Form 4-B" literally, and it is the only place a client-born Pokémon
crosses into the register. It is **not in the launch scope** and the launch
build must not need it.

---

## §4 The server model

Entities (api-time, `src/entities/pmd/`, `TimestampedEntity`,
`@ManyToOne(() => User)`, registered in `mikro-orm.config.ts` `entities`;
**migration operator-run**):

```ts
PmdRegisteredPokemon {
  id: uuid;                       // the identity; the client roster entry uses it as its id
  user;                           // current owner
  holder: 'roster' | 'vault' | 'listing' | 'parcel';
  species: string; dexNo: number; shiny: boolean; gender: 'M'|'F'|null;
  origin: 'starter'|'partner'|'raid'|'vault'|'event'|'filed';
  provenance: jsonb;              // mint event + transfer chain (doc 24 §3.1 shape)
  mirror: jsonb | null;           // last synced gameplay state: level, moves, iq, statBoosts, heldItem
  mirrorHash: string | null;      // sha256 of a canonical serialisation of `mirror`
  status: 'active' | 'released' | 'transferred';
  releasedAt?: Date;
}
PmdRaidClaim { user; weekKey; pokemonId; }   // unique (user, weekKey)
```

`PmdVaultPokemon` from doc 24 §3.1 **collapses into this entity**: a vault
Pokémon is a register row with `holder: 'vault'`. Doc 24's ledger,
provenance and conservation rules apply unchanged; the register is the one
table both features read.

**Mirror on sync.** `putSave` (`pmd.service.ts:65-87`) gains one step: for
every roster entry whose `id` matches a register row of this user with
`holder: 'roster'`, copy the gameplay fields into `mirror`, recompute
`mirrorHash`, and — the only rejection — refuse the blob with a keyed 400 if
the entry's `species`/`shiny`/`dexNo` disagree with the row (a client tried to
re-skin a registered Pokémon). A roster entry claiming a register uuid the
user does not hold is stripped from the accepted blob and logged.

**Evolution is not a re-skin** (2026-09-28). Evolving at the Luminous Spring
(doc 12) is the one legitimate way a registered Pokémon's species changes,
and the register learns it from the next synced save: a species that the
row's species evolves into — forward only, one step or several, along the
Spring's own edges — moves the row's `species`/`dexNo` to the evolved form,
with the dex number from the shared table. The edges are
`EVOLUTION_EDGES` in `libs/pmd-contracts`, generated from the client's
`evolutionTargets` (`pnpm run generate:evolution-edges`); `evolution.spec.ts`
fails when the two disagree. Backwards, across a branch, or off the line is
still the keyed 400. What was minted stays in `provenance`, which is never
edited. Until this landed the register did not know about evolution at all,
so a player who evolved a registered Pokémon had **every** save refused —
boot and checkpoint alike — and the server kept the last save from before it.

**Cap.** `PmdSaveBlobSchema.roster` gets `.max(BALANCE.rosterCap)` (1000) in
`libs/pmd-contracts`, and the register enforces `count(user, status active)
≤ 1000` on every mint (§6).

**Set free.** `POST /pmd/registry/:id/release` — the row goes `released`,
final; it can never be re-added, sold or listed. The client deletes the
roster entry only after the server confirms (offline: the local delete is
queued in `pmdTownRecords.pendingReleases` and replayed on the next sync;
the roster cap counts the entry as gone immediately so the player is never
stuck).

**Pagination** — see §7.

---

## §5 Fairness in sparring: the attestation

Doc 25's sparring is P2P and has no server in the loop, so "only registered
Pokémon may spar" needs a way for a *peer* to check a claim the server made.
The mechanism is an **attestation**: a short document the server signs and
the client carries into the lobby.

```
GET /pmd/registry/attestation
→ { payload: base64(json), sig: base64(ed25519) }
payload = {
  user: <player card id>, teamName, rankTier, issuedAt, expiresAt (+24h),
  pokemon: [{ id, species, dexNo, shiny, mirrorHash, level, moves[] }, …]   // holder = roster, status active
}
```

- The server signs with an **Ed25519 private key** held in api-time's env;
  the **public key ships in the client bundle** (`environment.registryPublicKey`)
  and in `libs/pmd-contracts` so both sides agree on the canonical JSON.
  Verification is `crypto.subtle.verify` in the browser — no library.
- The dojo lobby (doc 25 §4.3, doc 26 §3's `SeqTable` seats) exchanges
  attestations as part of `dojoStart`. Each peer verifies the signature,
  the expiry, and that every Pokémon the opponent seats is (a) in the
  attestation and (b) matches the declared level and moves. A mismatch is a
  refused seat with a keyed reason — never a silent downgrade.
- **Level sync** (doc 25 §5.1) still applies on top: the attested level is
  the *ceiling*, the ruleset cap is the level used.
- **Offline face.** The attestation is cached in `pmdTownRecords.attestation`
  until `expiresAt`; a player whose connection drops mid-session keeps
  sparring for the rest of the day. With no cached attestation the Spar tab
  shows Chansey's line about unfiled fighters and the solo mazes stay open.
  Guests have no register and therefore no attestation: solo only, said in
  one keyed line.

What this buys, honestly: species, shininess and the *synced* level/moveset
of every combatant are verifiable by every peer. Damage rolls remain
attacker-computed and owner-applied (doc 25 §4.5) — the attestation makes
the *inputs* to a fight honest; it does not arbitrate the fight. Together
with "no ranked mode" (doc 19 §5.1) that is a fair game between friends and
a pointless game for a cheater, which is the design goal.

> **Gap found 2026-10-15 (doc 62).** As specified above the attestation is a
> bearer document: it names an account, not the peer presenting it, so a
> copy verifies from any other peer. Doc 62 binds it to a device key and a
> per-lobby seat proof, and splits the backend and client work into lanes.

---

## §6 The roster cap: 1,000

`BALANCE.rosterCap = 1000` — one number, in `shared/config/balance.config.ts`,
mirrored as the contracts `max()` above. It counts every roster entry: party,
storage, residents (doc 22 §7), pond catches (doc 27). Item storage keeps its
own rank-based cap (doc 04); this is separate.

Behaviour at the cap, one rule everywhere: **the acquisition is refused with a
keyed line, never silently lost.** Wild recruit prompt does not appear
("Kangaskhan has no shelf left"), fishing refuses the catch (doc 27 §5), a
market withdrawal of a Pokémon stays in the vault with the line, a raid prize
stays claimable on the register until space exists. The line names the
remedy: *set some free at Chansey's desk*.

**Set free** is a first-class action in the team desk and storage dialogs:
multi-select, a `DialogService.confirm()` that names the count and warns that
registered Pokémon lose their seal for good, then the local delete (+ the
server release for registered ones, §4). The hero and partner cast anchors
(`heroRosterId`/`partnerRosterId`) cannot be freed — the story needs them
(doc 13 §13) — and the UI says so instead of hiding the option. Freeing is a
soft delete on the server (status), a hard delete locally (the RxDB row goes;
the save is the player's).

---

## §7 Pagination: a thousand rows on a retro list

Three surfaces render the roster today and load it whole
(`SaveService.getRoster()`, `save.service.ts:119`): the storage dialog, the
team desk, and the Pokémon selector used by residents and the Post. At 1,000
entries a whole-list render is slow on a phone and unusable with a d-pad.

**Client — page-based, not virtual-scrolled.** The house list is a retro
menu with a cursor (ticket #150), and a cursor wants pages: *Page 3 / 20*
in the frame's header, `PageUp`/`PageDown` and the pad's shoulder buttons
(`LibGamepadButton.L1/R1`) to page, arrows within the page, `Home`/`End`
to jump. `BALANCE.rosterPageSize = 50`. A `RosterQueryStore` (signals) holds
`{ page, pageSize, sort, filter }` and derives the visible slice from the
RxDB query — RxDB itself does `.find().sort().skip().limit()` on the Dexie
index, so the DB pages, not the component. Filters: species text, type,
registered/unregistered, origin, level band, shiny; sort: level, name,
recruited date, registered first. The store is one shared piece used by all
three dialogs. CDK virtual scroll is deliberately not used: it fights the
cursor model and the `--ui-magnification` pane sizing (doc 22 §5.4 makes the same
call for the palette).

**Server — keyset (cursor) pagination, one helper.** Every list route in this
epic (register, vault, market listings, parcels, home directory) uses the
same shape, so it is one helper in api-time and one schema in contracts:

```ts
// libs/pmd-contracts/src/paging.ts
export const PageQuerySchema = z.object({
  cursor: z.string().optional(),                 // opaque: base64(json({ t, id }))
  limit: z.number().int().min(1).max(100).default(50),
});
export const pageOf = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });
```

```ts
// apps/api-time/src/app-modules/pmd/paging.ts
export async function keysetPage<E extends { id: string; createdAt: Date }>(
  em: EntityManager, entity: EntityName<E>, where: FilterQuery<E>, q: PageQuery,
) {
  const c = q.cursor ? decodeCursor(q.cursor) : null;                      // { t: iso, id }
  const rows = await em.find(entity, {
    ...where,
    ...(c ? { $or: [{ createdAt: { $lt: new Date(c.t) } },
                    { createdAt: new Date(c.t), id: { $lt: c.id } }] } : {}),
  }, { orderBy: { createdAt: 'desc', id: 'desc' }, limit: q.limit + 1 });
  const items = rows.slice(0, q.limit);
  const last = items[items.length - 1];
  return { items, nextCursor: rows.length > q.limit && last
    ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null };
}
```

Keyset beats `offset` here because rows are inserted and released while a
player pages (a market page that skips or repeats an item is a bug report),
and because `findAndCount` on `offset` degrades linearly. The DTO is
`createZodDto(PageQuerySchema)` exactly like the other pmd DTOs
(`dto/index.ts`), and each list route composes `pageOf(ItemSchema)` for its
response. A composite index `(user, created_at, id)` on every paged entity
comes with the migration.

**Angular side of server pages** is the same `RosterQueryStore` shape with a
`cursor` instead of a `page` (`nextCursor` chain kept in an array so *Back*
works), so the market, vault and directory tabs page with the same keys and
the same header text as the local roster.

---

## §8 UI

- **The seal.** A 12 px guild-seal glyph (`icon/` on the CDN holds status
  glyphs; if none fits, a two-colour primitive) after the name on every roster
  row, team card, party-sidebar entry and hub ghost label; presence gains a
  flat `vf` (0/1) so teammates see it. Text label "Registered" in the
  detail pane and as the accessible name — never the icon alone.
- **Register page** at Chansey's desk (a tab on the team-management dialog):
  registered Pokémon first, origin and date, *Set free*, and the count
  against the cap ("742 / 1,000"). Guests see their roster with no seals and
  one keyed line.
- **Cap meter** in the Guild Register's header, on both tabs (Pokémon left
  `storage-dialog` on 2026-07-21; the register at Chansey's desk is the
  roster's storage, a party strip over a box of icons since 2026-10-12 —
  doc 29 §6f).
- **Sparring lobby** shows each seated Pokémon's seal; an unregistered pick is
  disabled with Chansey's line as its description.

---

## §9 Offline, honestly

| Mechanism | Offline |
|---|---|
| Playing with any Pokémon solo | unchanged, fully local |
| Quiz starter / partner registration | the local roster entry is created as today; the register call is queued (`pendingRegistrations`) and replayed on the next successful sync; until then the Pokémon shows no seal and Chansey's line says the form is in the post |
| Raid claim registration | same queue; the weekly prize is not lost — the server mints it on replay against the same week key |
| Attestation for sparring | cached ≤ 24 h; otherwise solo only |
| Run field reports | queued; replayed within 48 h of `startedAt`, else the recruits stay unregistered |
| Set free | local delete now, server release queued |
| Cap | enforced locally from the roster count; the server re-checks on sync |
| Paging | local roster pages need no network; server lists show the cached last page + the feature's authored line |

No gate reads the register (OFF-1); the register only decides *what trades*
and *who spars*, both of which are online by nature.

---

## §10 Accessibility (WCAG 2.2 AA)

- Seal + text label, never colour or icon alone (1.1.1, 1.4.1).
- Page controls reachable by keyboard, pad and touch; page position announced
  in a live region on change; focus stays on the cursor row across pages.
- Filters are labelled form controls; results count announced.
- Set-free confirm names the count and consequence in text; no time limit.
- Sparring refusals are announced with the reason, and the reason is text.

## §11 Tests

- Contracts: `roster.max(1000)`; `PageQuerySchema` bounds; cursor round-trip.
- Server: mint uniqueness (16 starters, 1 partner, 1 raid/week); species
  validated against the shared tables; a blob re-skinning a registered
  Pokémon is refused; a foreign register uuid is stripped; release is final;
  keyset paging never skips or repeats across concurrent inserts; attestation
  signature verifies with the shipped public key and fails on tamper/expiry.
- Client: cap refusal on recruit/catch/withdraw with the keyed line; cast
  anchors cannot be freed; `RosterQueryStore` paging/filter/sort; queued
  registrations replay idempotently; lobby refuses an unattested seat.

## Definition of done

- [ ] `PmdRegisteredPokemon` (+ `PmdRaidClaim`, `PmdRunReport`) entity, mint routes for starter/partner/raid/recruit (field report), `dungeon-spawn-sets.generated.ts` in contracts, mirror-on-sync, release, keyset-paged list
- [ ] Ed25519 attestation route + client verification + 24 h cache; sparring lobby refuses unattested seats
- [x] `BALANCE.rosterCap = 1000` + contracts `max`, refusal lines at every acquisition point, Set free with cast-anchor protection — shipped
- [x] `RosterQueryStore` + paged, filterable, sortable roster lists in storage, team desk and selector; server `keysetPage` helper + `PageQuerySchema` — client half shipped (`RosterQueryStore`, `roster-query.spec.ts`); `libs/pmd-contracts/src/paging.ts` carries the shared half. #203 reworked the register rows into one row per Pokémon with an anchored five-action menu
- [x] Seal glyph + "Registered" label on rows, cards, sidebar, ghosts; `vf` presence field — shipped in 73cf1c0a (#24): `shared/components/registered-seal/registered-seal.component.ts` (glyph and word, both states) in `team-management-dialog` rows, `party-sidebar.component.ts` and `party-status-dialog`; hub ghosts append the seal and label when `vf === 1` (`hub-world.scene.ts:1431`); `vf` is on the presence payload (`party-session.service.ts:220,1834`) and set on hub entry (`hub-world.scene.ts:365`)
- [ ] Doc 24's `PmdVaultPokemon` folded into the register; doc 25's lobby reads attestations
- [ ] Offline queues for registration and release; airplane-mode e2e (deploy-time)

## Ticket decomposition

**T7a — Guild Register, server** (app `api-time` + `libs/pmd-contracts`; migration operator-run). Entities (incl. `PmdRunReport`), mint routes with shared species tables moved to contracts, the field-report run start/end routes with every §3.1 check, mirror-on-sync in `putSave`, release, attestation signing (key from env), `keysetPage` + `PageQuerySchema`, composite indexes. Touches `apps/api-time/src/app-modules/pmd/**`, `apps/api-time/src/entities/pmd/**`, `apps/api-time/src/mikro-orm.config.ts`, `libs/pmd-contracts/**`. Depends on nothing hard; T6a should build on it (the vault Pokémon table is this one), so **T7a lands before T6a**.

**T7b — Guild Register, client** (app `pmd-online`). Registration calls at quiz/partner/raid with offline queues, run start/end field reports from `dungeon.scene` (enter, clear, collapse, escape), seal UI + presence `vf`, cap + refusals + Set free, `RosterQueryStore` + paged dialogs, attestation fetch/verify/cache, lobby check hook for T5b. Touches `core/services/registry/**`, `core/services/save/save.service.ts`, `core/services/database/**`, `core/services/party/party-session.service.ts`, `shared/components/dialog/storage-dialog/**`, `shared/components/dialog/team-management-dialog/**`, `shared/components/dialog/pokemon-selector-dialog/**`, `shared/lib/roster/**`, `shared/config/balance.config.ts`, `core/scenes/dungeon/dungeon.scene.ts` (raid claim), `core/scenes/personality-quiz/**`, `public/i18n/**`. Depends on T7a.

Acceptance for both follows the house format (lint, both api-time tsconfigs + unit + integration on the server; lint, `tsc -p tsconfig.app.json`, `pnpm run test`, `validate:story-keys` on the client; skip Playwright; `git status --porcelain`).
