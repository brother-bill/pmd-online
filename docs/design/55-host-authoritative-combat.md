# 55 — Host-authoritative combat in party dungeons

_Provenance: written 2026-10-05 by the planning run of ticket #1516, from the
owner's co-op playtest the same day (host Cyndaquil, peer Groudon) and the
owner's follow-up correction. **Plan only. No code has changed.** (Written
as a plan. **Since built — 2026-10-12 note:** all ten §6 tickets landed on
2026-10-05/06: 1 #653, 2 #654, 3 #655, 4 #659, 5 #660, 6 #662, 7 #663,
8 #664/#667/#668 with the follow-up #669, 9 #665/#666, 10 #661. The *As
built* notes in §4 and the names in §6.1 record what they settled.) Every claim
below was read in the code at `44cddbc2`. Line numbers drift, so a child
re-reads its lines before building on them. The authority rule in §4 is the
owner's, from the ticket. The defaults in §5 are this run's, each marked._

> **Owner (2026-10-05):** "I did 112 damage to a wingull as groudon, but on
> my friend's host screen I did 23 damage. The wingull died on my screen, but
> survived in my friend's screen. That should never happen. Damage
> calculation should be run through one person (usually the host)."
> Plus: the host's battle log misses the peer's lines, other players' damage
> numbers are late, teammates' blinks and item animations don't show, remote
> walking jitters, a dead player doesn't follow down the stairs, and an
> abandoned run lifted the first-clear cap.

## §0 In one screen

| # | Symptom | Cause (short) | Tickets |
|---|---|---|---|
| — | 112 on one screen, 23 on the other; the Wingull "survived" | **Not a second damage roll.** No code recomputes a teammate's hit (§2). The screen that read 23 was a **non-floor-host**, labeling the floor host's absolute HP update as "HP lost": 23 is a Lv 7 Wingull's whole HP. The floor host sends the killed enemy's HP **before** its `enemyDefeated`, so the non-host zeroes the body first. Then the removal, the faint, the log line and the EXP all look the enemy up through `getAllEnemies()`, which filters `hp > 0`, and find nothing. The body stands at 0 HP until the next enemy-phase sweep. The same lookup bug makes the **floor host** miss every peer kill's faint, log line and EXP. And 112 means Groudon was **uncapped**: a capped Groudon in Tiny Woods does 6–7. | 1, 3–8 |
| 1 | The host doesn't log the peer's hits | No path writes a log line for a teammate's strike. The only one that would (`peer-defeated`) is lost to the lookup bug above | 1, 6 |
| 2 | Teammates' damage numbers are late | The strike leaves at the attacker's hit frame. The host holds the number for the replayed swing, and third clients wait one more hop | 6 |
| 3 | Teammates' blinks and item animations don't show | Of 15 cues, 6 replicate (§3.3). Item use and eating go on the wire as a plain `wait` | 7, 8 |
| 4 | Remote walking jitters | A ghost glides to the **latest 100 ms presence sample** in a fixed 160 ms. The ordered per-step `peerMoved` stream it could follow drives only the collision mirror | 10 |
| 5 | A dead player waits out the stairs timer | The downed client tells everyone else it is ready but never marks **itself** ready, so its own 10 s vote timer is what moves it | 1 |
| 6 | The cap lifted after an abandon | No member's clear record ever crosses the wire. Only the run **starter's** does, as `hostFirstClear`. After an abandon, Rest or collapse, whoever restarts or resumes is the new starter. A veteran starter caps nobody but the newcomers | 4 |

## §1 The 112 / 23 split, exactly

### §1.1 Who was the floor host

The floor host is not the player who made the party or started the run. It is
the lowest Trystero id on the floor (`host-election.ts:21`,
`floor-sync.service.ts:2013`), re-drawn every page load. The HUD crown (doc 51
ticket 9, #543) marks it. **The code can produce a 23 on Cyndaquil's screen in
exactly one way: Cyndaquil's client was NOT the floor host and Groudon's was.**
If Cyndaquil had held the floor, its label for Groudon's hit would be the
number Groudon reported, by construction (`dungeon.scene.ts:3578-3596` emits
`damage` as received). That is the owner's own reasoning, and it holds. The
premise that the "host" in the report was the floor host is what fails.

**To confirm from a log:** `__pmdTestApi.mpLog()` / the Party Status report on
Groudon's side shows `intent-out … (self-host)` for its strikes. The crown
was over Groudon's name.

### §1.2 Where 112 came from (Groudon's client, the floor host)

- The strike resolved locally: `turn-engine.ts:2629-2663` `playCombatStrikes`
  → `resolveMirrored` (`:2675-2699`) → `CombatResolver.resolveSingleTarget`.
  The calc is `calculatePMDDamage(attackerSpecies, defenderSpecies, move,
  {attackerLevel, defenderLevel, stages, abilities, hp fractions, crit,
  weather, combatBonuses …})` (`combat-resolver.ts:1343-1385`). That is
  **species + level**, not the body's `atk`/`spAtk`, so the level is the
  dominant input. (Since 2026-12-07 the calc reads the body's own four
  stats, `attackerStats` / `defenderStats`, doc 01 row 2; the level still
  drives them.) Then one variance draw, `randInt(16)` (`:1398`), comes from
  `gameplayRng`, seeded `floorSeed ^ 0x9e3779b9` on each client
  (`dungeon.scene.ts:5436`, `:6086`).
- The label is `finalDamage`, unclamped (`combat-resolver.ts:1639-1648` →
  `dungeon.scene.ts:4501`). So 112 is the hit, even though the Wingull had
  far less HP.
- 112 says Groudon was **uncapped**. The worked figures from the formula
  (`pmd-damage.ts`, IV 31 / EV 0 attacker) against a Lv 7 Wingull: a regular
  (typeless) attack does about 6–7 at Lv 5 and about 91–118 at Lv 32. A
  100-power Rock move does 18–24 at Lv 5 and 90–116 at about Lv 15. Tiny
  Woods' cap is `max(recommendedLevel 3, starterLevel 5) = 5`. A capped Groudon could
  not deal 112. This is item 6 showing up in item 0's numbers (§3.6). Crit,
  effectiveness and the roll index are not recoverable without the session's
  log.

### §1.3 Where 23 came from (Cyndaquil's client, not the floor host)

1. Groudon's client, as floor host, put the strike on the wire at the hit
   frame in this order (`dungeon.scene.ts:1261-1274`, with the defeat report
   held by `holdStrikeReports` / `releaseStrikeReports`,
   `floor-sync.service.ts:1476-1485`):
   1. `attack` → `peerActed`;
   2. **`hostReportStrikeHp(wingull, 23 − 112 = −89)`** → `enemyHpSet`. The
      loop at `:1266-1270` walks the scene's `this.enemies`, which still holds
      the KO'd body;
   3. the released `defeatEnemy` → `enemyDefeated`.
2. Cyndaquil's client applies `enemyHpSet` first. `setReplicatedEnemyHp`
   (`turn-engine.ts:4691-4711`) clamps −89 to 0 and labels the **delta**,
   `localHp − clamped = 23 − 0 = 23`. A Lv 7 Wingull's max HP is
   `floor(95·7/100) + 7 + 10 = 23` (`entity-stats-factory.ts:97`, IV 15). So
   **23 was the HP it had, not a damage roll**. It then sets `hp = 0` and does
   not remove the body.
3. `enemyDefeated` arrives. `onEnemyDefeated` (`dungeon.scene.ts:3394-3397`)
   calls `creditSharedDefeat` (`:6755-6765`) and `removeReplicatedEnemy`
   (`:6774-6794`). Both find the enemy through `turnEngine.getAllEnemies()`,
   which is `this.enemies.filter(e => e.stats.hp > 0)` (`turn-engine.ts:3898`).
   The 0-HP body isn't in it, so **both return early**: no faint, no
   `peer-defeated` log line, **no EXP for Cyndaquil**. The roster repair skips
   defeated ids (`enemy-roster.ts:85`), so it doesn't help.
4. The Wingull stands on Cyndaquil's screen at 0 HP until that client's next
   enemy phase, where the dead-enemy sweep (`turn-engine.ts:1244-1256`)
   `destroy()`s it with no faint. Rounds are danger-scoped, so if the Wingull
   was the last enemy in range, that tick may be a long way off. It
   "survived".

**The same lookup bug runs the other way on the floor host for every PEER
kill.** `onEnemyDamageIntent` sets the HP to 0 first (`dungeon.scene.ts:3582`),
then the peer's `defeatEnemy` → `enemyDefeated` → the same two early
returns. The floor host's team is never paid for a teammate's kill, sees no
faint and gets no log line. `peer-strike-timeline.spec.ts:130,146` calls
`removeReplicatedEnemy` on a body at `hp: 5`, so the real order is untested.

### §1.4 What the owner's correction expected, checked

The owner asked for a second, independent damage calculation for peer actions
on the host. There is none (§2: the mirror never takes a turn,
`turn-engine.ts:1329`; `RemotePeerEntity.waitForAction` returns `wait`,
`remote-peer-entity.ts:80`). The operator's note that peer→host intents have
no ack or retry is out of date. Doc 39's sequenced outbox, watermark and dedupe
are live on the floor channel (`floor-sync.service.ts:1410-1458`,
`:2068-2129`, `:2132-2181`). What the correction got right: **two screens
showed two different numbers for one hit, and that must be impossible.**
Today it is possible because (a) a non-host's label is an HP delta, not the
hit, (b) the KO order breaks removal, and (c) each client rolls its own
strikes against its own copy. The design in §4 removes all three.

## §2 Every path that computes or applies an outcome of a peer's action

**On the attacking peer** (all resolve locally, with that client's RNG and
copies):

| # | Path | Where | Outcome |
|---|---|---|---|
| P1 | Move / regular attack | `turn-engine.ts:2629-2699` → `combat-resolver.ts:1343-1399` (calc + roll), `:1606` (HP), `:1639` (`ENTITY_DAMAGED`), `:1667` (KO) | damage, crit, eff, KO, self effects |
| P2 | Damage report | `dungeon.scene.ts:4500-4521` → `reportEnemyDamage` → `damageEnemy` | an absolute number |
| P3 | Status / stage on an enemy | `onEnemyEffectApplied` (`:3570`) → `enemyEffect` | statuses, stages |
| P4 | KO report | `:4544-4559` → `reportEnemyDefeated(byPlayer)` → `defeatEnemy` | the kill, and whether the team earned it |
| P5 | Thrown item hits | `item-use-handler.ts:1250` → the P2 path. The flight replay (`renderPeerThrow`, `:6801`) is visual | damage |
| P6 | Orbs / used items affecting enemies | `item-use-handler.ts:153-218`, sent as a plain `wait` (`dungeon.scene.ts:1233-1235`) | local only; doc 10 §2.2's known gap |
| P7 | A move on a teammate | `strikeResolved` hits, the floor host's own strike included (2026-12-26); `itemHitPeer` for a thrown item → the target's owner applies | the teammate's HP, statuses, stages |
| P8 | Escort damage | `reportEscortDamage` → `damageEscort` | escort HP |
| P9 | Trap on an enemy | `trapSprung` with `targetEnemyId` | statuses, stages |
| P10 | Self-destruct | `combat-resolver.ts:573-587` | its own KO |
| P11 | Own EXP | the engine's local award + `creditedDefeats` | XP |
| P12 | Weather moves | applied again on observers (`renderPeerAttack` `:6844`) | weather |
| P13 | Striking the shopkeeper | `KECLEON_THEFT {cause: 'assault'}` | shop hostility |

**On the floor host** (applies the peer's outcomes; recomputes nothing):

| # | Path | Where |
|---|---|---|
| H1 | `damageEnemy` → `hp -= reported`, `hostSetEnemyHp`, label = the reported number, no log | `floor-sync.service.ts:2228-2231` → `dungeon.scene.ts:3578-3596` |
| H2 | `enemyEffect` → `enemyEffectSet` → every client's `applyReplicatedEnemyEffect` | `floor-host.ts:~465`, `turn-engine.ts:4663` |
| H3 | `defeatEnemy` → `enemyDefeated` + the frozen EXP roster, on the reporter's say-so | `floor-host.ts:478-506` → `dungeon.scene.ts:3394` (the lookup bug) |
| H4 | `damageEscort` | `dungeon.scene.ts:3597-3618` |
| H5 | `attack` → `peerActed` (visual; dropped silently if the allowance is spent, `floor-host.ts:296`) | `floor-host.ts:280-298` |
| H6 | HP back-stops: `hostReportStrikeHp` (own strikes), round-end `broadcastEnemyHpDiffs` | `dungeon.scene.ts:1265-1270`, `:7154-7169` |

**On every other client:** `enemyHpSet` → `setReplicatedEnemyHp` (label = HP
delta, `turn-engine.ts:4691`); `enemyDefeated` → `creditSharedDefeat` +
`removeReplicatedEnemy`; `enemyEffectSet` → `applyReplicatedEnemyEffect`.

**Where it can still split today:**

- **Drops before the outbox.** `submitIntent` returns on `_desync()`
  (`floor-sync.service.ts:1411`). Held strike reports are discarded at floor
  teardown (`:1388`). Spending intents are dropped during
  recovery/handover/cold join (`:1417`).
- **Acked but discarded.** `onEnemyDamageIntent` returns when the host has no
  living copy (`dungeon.scene.ts:3579-3581`), yet the seq is still acked.
- **Absolute overwrites.** `enemyHpSet` overwrites every copy. A copy that
  already died locally ignores any later HP (`turn-engine.ts:4693`), so
  "dead here, alive there" never heals.
- **Rolls against different copies.** Two clients' copies of one enemy can
  differ in HP or stages (a lost `enemyEffect` is hash-invisible, doc 39 §1.2),
  and each attacker rolls against its own.

## §3 The six playtest items

### §3.1 Battle log (item 1)

Nothing writes a line for a teammate's strike. `renderPeerAttack`,
`onEnemyDamageIntent` and `setReplicatedEnemyHp` only draw. The lines that do
reach other screens: enemy status/stage lines (through
`applyReplicatedEnemyEffect`), `peer-defeated` (lost to §1.3), shared-kill EXP
lines, `peer-down` / `revived-by`, and friendly fire / item hits for the
target only. Enemy attacks on teammates ARE logged everywhere (puppets replay
`applyReplicatedHit`, `combat-resolver.ts:649-712`).

### §3.2 Late numbers (item 2)

A peer strike leaves at the attacker's hit frame (doc 51 ticket 6). The host
holds the number until its replayed swing reaches the hit
(`outcomeDelayMs`, `attack-timeline.ts:141-145`). Third clients get
`peerActed` and then `enemyHpSet`, both relayed: one more hop. DoT, regen and
enemy-on-enemy damage reach peers at the round-end diff, with no `byPeerId`,
so they draw on arrival. Thrown-item damage and enemy effects are not on the
timeline at all, so they land before their flight or swing.

### §3.3 Animation audit (item 3)

| Cue | Replicates to teammates today? | How |
|---|---|---|
| Attack swing | **yes** | `attack` → `peerActed` → `renderPeerAttack` / `AttackTimeline`. Dropped silently when the host finds the allowance spent |
| Move VFX + hit/miss/crit sound | **yes** | `peerActed.vfx` / `sfx`, at the hit-frame offset; movesets preloaded from presence `mvs` |
| Hurt blink on an enemy a teammate hit | **no** | neither `onEnemyDamageIntent` nor `setReplicatedEnemyHp` flashes |
| Hurt blink on a teammate's ghost | **no** | the ghost has no flash; only your OWN body blinks on a replayed enemy hit |
| Damage number | partial | enemies only; an enemy's hit on teammate A draws no number on teammate B (`applyReplicatedHit` emits only when `real`) |
| Faint (enemy) | yes, **except §1.3** | `enemyDefeated` → `removeReplicatedEnemy` |
| Faint (teammate) | partial | log + banner; ghost dims to 0.25 from presence; no faint animation |
| Status puff / badge | enemies yes (not held to the hit); teammates badge only | `enemyEffectSet`; presence `st` → `peer-status-rigs.ts` |
| Stat-change arrow | enemies yes; teammates persistent badge only, no one-shot arrow | `enemyEffectSet`; presence `stg` |
| Item throw | flight only | `peerThrew` → `renderPeerThrow`, from the presence tile; the ghost turns, never plays a throw (before ticket 8; see §4.8 as built) |
| Item use (orbs …) | **no** | sent as `wait` |
| Eating | **no** | sent as `wait`; belly is not in presence |
| Level-up | **no** | presence `level` updates the mirror silently |
| Mega evolution | partial | presence `mega` rebuilds the ghost; no sound, line or transition. `megaEvolve` sends no intent at all (`mirrorActionToParty` has no branch) |
| Emote | **yes** | party `chat` action, performed on the ghost |

### §3.4 Remote movement (item 4)

`updateGhost` (`dungeon.scene.ts:2299-2360`) runs on the 100 ms presence
reconcile. It kills the running tween and glides **linearly in
`BALANCE.ghostGlideMs` (160 ms) to the latest sampled tile**. Two steps in one
sample become one straight glide of the same 160 ms: double speed, a corner
cut. A late sample is a pause. The ordered, gap-free `peerMoved` stream
(`onPeerStepped`, `:3409-3415`) moves only the collision mirror. So the
picture runs on the lossy channel while the exact one sits unused.

### §3.5 Dead player and the stairs (item 5)

`session.onStairsVote` (`dungeon.scene.ts:3675-3704`): a downed receiver opens
the vote with `ready = {proposer}` and calls `signalStairsReady(floor)`. That
tells everyone **else**. It never calls `markStairsReady(selfId)`, and
`markStairsReady`'s participants include self (`:4011-4014`). The alive
player resolves at once; the downed one waits `BALANCE.stairsVoteMs` (10 s).
A second hole: a player who faints **after** the vote opened is never marked
ready by anything (`handlePlayerDown` / `mpSpectatorDown` don't touch the
vote), so everyone waits the full 10 s.

### §3.6 The first-clear cap (item 6)

`firstClearLevelCap` (`first-clear-cap.ts:72-85`) reads two inputs: this
save's clear record and the starter's `hostFirstClear`. No member's record is
ever sent (`PeerPresence` has none, and `missionRsp` carries missions only).
The paths:

| Path | Cap lifted for others? |
|---|---|
| **The next attempt is started or resumed by a veteran** (after an abandon, Rest or collapse: whoever presses Enter/Resume is the new starter, `hub-world.scene.ts:2639-2651`) | **Yes. The hole the owner hit.** |
| Resume of a parked run (`launchFrozenRun`, `:2333-2357`): `PmdRunState` keeps no cap, so the resumer's record decides again | **Yes**, if a veteran resumes |
| Abandon / collapse themselves | No: they mark nothing cleared (`recordClear` only on `'clear'`, `dungeon.scene.ts:4824-4848`). They only create the restart above |
| The uncleared starter leaves mid-run | Not that run (the cap is latched at entry, `:781`). Yes for the next one |
| Rejoin / whereabouts / late joiner / Follow | No: `describeForParty` passes the flag on |
| Floor-host migration | No: the cap is per client, latched at entry |
| Progress read failure | Reads as cleared (uncapped). Edge case |

**The host's copy of a peer is the capped body.** Presence sends the capped
`level` and stats (`dungeon.scene.ts:1463-1480`), and the mirror folds them
(`remote-peer-entity.ts:166-190`). So the cap never disagrees between screens
today. It disagrees between **members**, by design of the current rule. The
owner's rule from this ticket replaces that: **no member enters uncapped while
any member of the run has not cleared the dungeon.**

## §4 The design

### §4.1 The authority rule (amends doc 10 §2.1 rule 3)

> **The floor host resolves every roll on a shared target.** A peer sends an
> ACTION: what it does, with what, which way, and the body it does it with.
> The host resolves damage, crit, effectiveness, accuracy, status, stages and
> KO with its own seeded stream, against its own copies. It broadcasts ONE
> ordered outcome event that every client renders identically, the host
> included. Nobody else rolls.

Doc 10 rule 3 currently reads "Player attacks: attacker resolves, reports
absolute `damageEnemy`". Ticket 7 rewrites it when the behavior flips. The
owner-authority rule (bucket 2) is unchanged for a player's **own body**. The
host resolves what the action does to that body (recoil, drain, self-boosts,
Rest), and the owner applies it from the event, exactly as `attackHitPeer`
works today. PP, belly and bag stay the owner's, spent at decision time.

**A move on another player's Pokémon** (2026-12-26). Every hit of a strike on
a teammate rides `strikeResolved`, whoever cast it: a heal, a cure, a stat
change, a shield, friendly fire. The owner of the body applies it once
(`TurnEngine.applyPeerAttackOnSelf`), and every screen prints the strike's own
log. The host's own strike used to leave those hits off and send
`attackHitPeer`, which carried damage and statuses only, so its Life Dew
healed nobody but itself. `attackHitPeer` stays for a spar (doc 25), whose
hits no host resolves, and carries the same effects (`PeerHit`).
`coop-ally-effects.spec.ts` casts every move that can reach another player,
from the host and from a guest.

An ability that acts on a teammate (Healer, Hospitality, Commander) is read
by the owner of the body it changes, from its own copy of the holder.
Teammates' copies are built after a floor begins, so the ones that act on
arrival run as each copy first appears (`TurnEngine.teammateArrived`).

### §4.2 The wire (ticket 3)

All new fields are optional, and every kind has a `parse*` row.

| Name | Direction | Shape (sketch) | Replaces |
|---|---|---|---|
| `strike` intent | peer → host, **at decision** (swing start) | `{ moveName?, direction, spd, followUp?: never, sheet: CombatSheet, hitDelayMs, animMs }`. The envelope's `seq` is the action id | `attack` + `damageEnemy` + `enemyEffect` + `defeatEnemy` from that peer |
| `CombatSheet` | inside `strike` / `useItem` | the attacker's body as the resolver reads it: species, mega forme, level, `levelCap?`, hp/maxHp, the six stats, ability, held item, the IQ skills the resolver consults, statuses, stat stages, `combatBonuses`, gender, travel speed. Ticket 5 enumerates the exact fields from `combat-resolver.ts` / `pmd-damage.ts` reads | presence-only mirror stats for this purpose |
| `strikeResolved` event | host → all | `{ peerId, seq, moveName, direction, at, strikes: [{ vfx, sfx, hits: ReplicatedHit[] }], self?: { damage?, heal?, status?, boosts? }, log: LogLine[] }`. `ReplicatedHit` gains `hpAfter` and `fainted`, and later `logTo?` (per-hit log grouping, below) | `peerActed` + `enemyHpSet` + `enemyEffectSet` for that strike |
| `strikeRefused` event | host → all | `{ peerId, seq, reason }` | the silent `[]` for a spent allowance |
| `useItem` intent / `itemUsed` event | both | `{ itemKey, target?, sheet? }` → `{ peerId, seq, itemKey, hits?, self?, log }` | `wait` for item use |
| `peerCue` intent / event | both, non-spending | `{ cue: 'levelUp' \| 'megaEvolve' \| 'eat', level?, forme? }` | nothing (new) |
| `FloorSimState.combat` | in snapshots | `'host'` when the floor host resolves strikes; absent = legacy | — |
| `LogLine` validator | — | `parseLogLine`: key under `dungeon.log.`, params primitives or nested `LogLine`, bounded depth and length | — |
| `MissionPlanResponse.cleared` | member → starter | `boolean`, always sent by a new build | — (ticket 4) |

`enemyDefeated` (with its frozen EXP roster) stays its own event, ordered
right after the `strikeResolved` that caused it, so the EXP fan-out is
untouched. The reducer applies each hit's `hpAfter` to `state.enemies`, so the
5 s hash keeps covering enemy HP.

**Per-hit log grouping (`ReplicatedHit.logTo`, #3268).** The event's `log` is
one block, and a screen that prints it all at `logInMs` prints every target's
lines before most of the hits land. So a hit may say which lines are its own:
`logTo` is the EXCLUSIVE end index into the event's `log` of the lines up to
and including this hit, and the hit's own lines are
`log.slice(previous hit's logTo ?? 0, logTo)`. It is counted across every hit
of the event in wire order (a `strikeResolved` reads `strikes[0].hits`, then
`strikes[1].hits`, …), so lines before the first hit's group (the "used Ember"
line) print with the first hit, and lines past the last hit's `logTo` (recoil,
a level-up) are the strike's tail. It rides `strikeResolved` and `itemUsed`,
the two events whose hits have a log beside them; `enemyActed` has no log, and
its parse drops the field.

- **Optional, additive.** An older host sends none, and an older client
  drops it like any field it does not know, so both print the block.
- **The parse** (`groupHitLogs` in `parse.ts`) keeps a non-negative integer
  that is no greater than `log.length` and no smaller than the last hit's
  kept `logTo`. Anything else drops the FIELD on that hit, never the hit or
  the event; a hit without the field is skipped by the comparison.
- **The host's fit.** `fitStrikeOutcome` drops lines no receiver could
  print and cuts the log to its bound, so it moves each `logTo` to the
  number of lines that survived before it: the hit still ends at the same
  line.
- **Producers.** Each one marks a target's end at the resolver's
  `endTargetHit` (doc 07 §3.5), as the log's length then (`HitLogEnds`), and
  `replicatedHitsFromResults` writes it onto that target's hit:
  `TurnEngine.resolveMirrored` (the host's own strike, one event per swing,
  so the count starts at its `strikeLog`) and `resolvePartyStrike` (a
  teammate's, one event for every swing, so the count runs across them).
  A result the hook never closes (Struggle, a move the resolver branches by
  name) carries none. `FloorHost.resolvedStrike` only appends to the log
  (the outlaw, the shop) and `settleTeammateKos` only appends (Aftermath),
  so those lines are the tail; a hit `submitHostStrike` leaves off (one on a
  teammate) gives its lines to the next hit. `party-strike.golden` pins the
  combat and leaves `logTo` out.
- **Consumers** are §4.5's observer rule.

### §4.3 How the host resolves (tickets 5 and 6)

- **One body per peer.** Party floors field no local allies
  (`mayFieldLocalAllies`, doc 51 §3 E), so each human is one body: the
  `RemotePeerEntity` mirror. The host folds the strike's `sheet` onto it
  (`applyCombatSheet`, next to `applyPeerPresenceToMirror`). The host then
  checks the sheet against the run's cap: a `level` above the run cap is
  resolved at the cap and logged to the mp event log. So **one** level reaches
  the calc, whatever a client believes.
- **A tile two bodies share** (in-game report 2026-12-28). A member who loads
  slowly is swept off the roster, a wild may take their entry tile, and they
  are seated on it when they arrive. The host's board holds one body a tile,
  so their mirror cannot stand there. Their strike resolves from a body off
  the board on their ordered tile, as a throw does (`strikeMirror`); it used
  to be refused, PP spent. The member then steps to the nearest free ground
  (`stepOffSharedTile`), as a late joiner does for a teammate.
- **Resolution** runs `CombatResolver.strikes(mirror, action, ctx)` on the
  host's engine at the mirror's ordered tile (`peerSharedPos`). It captures
  `CombatResult[]`, log lines and self effects into the event. The engine's
  local side effects (flash, number, faint) play on the host through the same
  timeline every observer uses (§4.5).
- **RNG: a per-action sub-stream.** `withSeededRng(mixSeed(floorSeed,
  hashString(peerId) ^ seq), …)` (`rng.ts:44,58`). Three consequences:
  - The host's `gameplayRng` (enemy AI) is never perturbed by a peer's
    action, so **solo play draws exactly what it does today and
    `combat-replay.golden.spec.ts` stays byte-identical**.
  - A re-sent intent resolves identically: the seq table dedupes it anyway.
  - A successor host that re-resolves an intent the old host's events never
    delivered (doc 39 §2.6 regression) gets the same numbers if its copies
    match.

  `resolve()` is synchronous, so the scoped stream is safe. The host's
  **own** strikes keep using `gameplayRng`, and they also produce a
  `strikeResolved` (ticket 6), so every screen renders host and peer strikes
  through one path.
- **What the host refuses:** an action out of turn or over allowance, an
  attacker that is down or at the stairs, a sheet that fails the parse. It
  answers `strikeRefused`, ordered, so the attacker's gate un-wedges by event
  rather than by timeout.
- **Every side effect of a KO** that is rolled must be rolled here too. Ticket
  6 inventories them: drops, mission progress, the Kecleon assault, Joy
  Ribbon XP, Counter/Mirror Coat memory, Destiny Bond, Aftermath.

### §4.4 The attacker's own screen (ticket 7)

The swing is predicted; the outcome is not.

- On decision: send `strike`, play the swing at once, and at the hit frame
  play the move's particles along the **predicted geometry**. The tiles the
  move reaches are deterministic; accuracy is not. No number and no HP
  change yet.
- At `max(hit frame, arrival of strikeResolved)` (+ projectile time): numbers,
  hit/miss/crit sound, blink, log lines, faint, self effects.
  - **RTT below the hit delay** (≈ 200–400 ms, per sprite): invisible, the
    same trick doc 51 §1 plays with the walk tween.
  - **RTT above it:** the number lags by `RTT − hitDelay`, and only the
    number.
- **Multi-hit and linked chains:** the host resolves the whole action. Swing
  1 is predicted, and swings 2…n play from the event (the count is a roll), the
  way `applyReplicatedEnemyAttack` plays an enemy's.
- **Confused attackers** do not predict (the direction is a roll); they swing
  when the event arrives.
- **No answer** within `BALANCE.strikeOutcomeTimeoutMs`: the swing ends
  without a number, the log says the move didn't go through
  (`dungeon.log.party.strike-lost`), and the gate opens. `strikeRefused` does
  the same at once.
- **Solo** never enters this path (`mpRoundMode` is false), so solo is
  unchanged.

As built (ticket 7):

- The engine's attack branch asks `strikesViaHost()` (session active, not the
  floor host, `combat: 'host'`, not a spar). There it decides what is the
  owner's — a seal, Taunt, no PP — and spends PP for **every move of a
  linked chain** at decision time, since the host casts the whole chain.
  A later link with no PP is not part of the cast (doc 30 §1.6), and the
  sheet's `pp` cannot say so: it is what was left after paying, so 0 is a dry
  move or a last point just spent. The strike of a move that heads a chain
  therefore carries `paidMoves`, and the host casts only those links. An
  attacker from before the field sends none and the host casts every link;
  a host from before it ignores the list and does the same.
  Then `onHostStrike` sends the `strike` with `combatSheetOf(leader)`, and
  at the hit frame `predictStrikeVfx` draws the move's particles on the tiles
  `RangeResolver` says it reaches. No RNG is drawn for the strike on the
  attacker's screen (PP Saver aside, which is the owner's).
- The scene puts that swing on the attacker's own `AttackTimeline`, so the
  outcome lands at `outcomeDelayMs(self)`: `max(hit frame, arrival)` plus
  the flight, exactly as a teammate's does on an observer. Swings 2…n play
  on the leader (`playResolvedSwing`) queued behind it. The turn ends when
  the last swing does (`HostStrikeTicket.settled`).
- Confusion: the swing gate (`SwingGate`, asked at the spacebar and at a
  menu pick) answers `'defer'` for a confused leader, so the attack commits
  with no animation and every swing plays from the event, in the host's
  direction. It answers `'refuse'` while `isCatchingUp()` — nothing swings.
- A charge turn: the event's log carries `dungeon.log.combat.charging`, and
  the attacker records `stats.charging` itself, so its own engine fires the
  release next turn (the sheet names it in `charging`). Its aim is the
  event's direction, and its body faces that way until the release (doc 83
  §3.8), so every screen shows one facing and the strike carries it. A
  charge the attacker's statuses take from it is gone on its own game first;
  its `wait` carries `chargeLost`, and the host's mirror drops it.
- Struggle goes to the host as the regular attack.
- The timeout releases the spend (`abandonStrike`) but leaves the strike in
  the outbox. An answer after it is drawn as any screen draws it, and lands
  on every copy.
- Under an older host nothing changes: the floor has no `combat`, and the
  peer resolves and reports as before. Thrown items go through the host
  too since ticket 8 (§4.8, as built).
- The attacker's own ordered KO settles the wild recruit roll and the
  Collector box locally (#7341). The KO reaches the attacker as an ordered
  `enemyDefeated` (`DungeonScene.takeTeammateKill`), not through
  `TurnEngine.defeatEntity`, which had been the only place either was rolled,
  so in a party only the floor host could recruit. When `byPeerId` is us and
  the frozen roster has us on it, the scene reads the candidate (species,
  level, moves, tile, boss, shiny) off its own copy of the enemy before the
  removal and, once the faint has played, calls
  `TurnEngine.settleOwnOrderedKill`: `tryWildRecruit`, then
  `rollBoxDrops` (Collector's box, and since 2026-12-22 the Treasure Box,
  doc 88 §5) with the local leader, as `defeatEntity` orders them.
  Once per enemy per floor; a boss, an empty roster (a trap, a status, the
  weather, an Aftermath splash) and the snapshot back-stop roll nothing, and
  `onWildRecruit` alone still gates the recruit (in the Pit all but a shiny, doc 03 §3; the dojo, seeded
  runs). The host's own strike kills roll in `defeatEntity` and never come
  this way; its own thrown-item kills do (`ownThrowKills`) and now roll as
  a solo throw kill does. No protocol change: recruitment stays the KO'ing
  player's own (`recruitment.ts`, NETCODE).

### §4.5 Every other screen, the host included (tickets 6 and 7)

One `strikeResolved` drives everything on `AttackTimeline` (doc 51 §2): swing
at 0; particles and sound at `hitDelayMs`; the number (**the hit's damage,
never an HP delta**), the blink, status puffs and stat arrows, and the log
lines at the hit (+ flight); the faint after. HP applies on arrival, as now.
`setReplicatedEnemyHp`'s delta label stays only for the round-end back-stop
(DoT, regen), which has no strike.

**An area move, one hit at a time (#3268).** The host resolves an area
move's targets in order (doc 07 §3.5) and the attacker's screen plays them
`aoeHitStaggerMs` apart; every other screen keeps the same order:

- **When a hit lands.** Hit `j` of a swing (its place in that swing's
  `hits`, the host's target order) lands at the swing's hit + the flight to
  its target + `aoeHitStaggerMs(j)`, and never before the hit ahead of it
  in the event (`renderResolvedStrike`'s `landings`). Its number, its blink,
  a cure's redrawn row and its faint (`strikeFaints` keeps the time) wait
  for it, and so do an enemy's status beam and icons, its stat arrows and
  its badge row's stages (`applyReplicatedEnemyEffect`'s `showInMs`, one
  held `AreaHitPlayback` hit). That covers an enemy (`landStrikeHit`), an escort
  (`setReplicatedEscortHp`'s `visualDelayMs`) and our own leader
  (`applyPeerAttackOnSelf`'s `timing`: the swing's hit frame here,
  `AttackTimeline.hitInMs`, plus the stagger; the engine adds its own
  flight and holds the hit's status beam, icons, stat arrows and HUD HP through
  `AreaHitPlayback`, as for a local area move). Our leader's hit prints
  none of its own lines there: they are the event's `log`, printed below,
  and printing them again from `applyReplicatedHit` doubled every line of
  a teammate's hit on us. The one line it still prints is
  a Reviver Seed's, which the host cannot know. A replicated enemy attack
  (`enemyActed`, no log) staggers hit `j` the same way in
  `TurnEngine.replayEnemyAttack`, its locally built lines with it.
- **The log.** With `logTo` on any hit, each hit's own lines
  (`hitLogGroups`) print when that hit lands, and the tail (past the last
  `logTo`) with the last hit, or at the last swing's hit if that is later;
  the attacker's own `self` lands with the tail. Without it (an older host)
  the whole log prints at the last swing's hit, as before, while the hits
  still stagger.
- **Only the drawing waits.** Every hit's `hpAfter`, status, stages and
  level land on our copies on arrival, and the reducer applies the event
  when it is ordered. Nothing the floor hash reads depends on playback
  time, so host and peer cannot drift over it (`floor-sim.spec`'s Rough
  Skin case: the hit order, the skipped targets and the hash are the same
  on both).

### §4.6 Reliability: what exists and what is left

Doc 39 is built on the floor channel: per-sender seq, ordered `intentsSeen`
watermark, host dedupe, one resend sweep, bounded give-up into a snapshot, and
the watermark migrating with the floor. `strike` rides it unchanged. **No new
retry mechanism.** The gaps that matter once outcomes are host-only:

- `submitIntent` returns silently on `_desync()` and drops spending intents
  mid-recovery. In host mode the attacker must not swing at all then: input is
  closed while `isCatchingUp()` / recovering (ticket 7).

  As built (2026-11-18, polish pass): the swing was refused, but a step, a
  wait and an item were still spent locally and then dropped. Every action
  now meets ONE gate at input, `FloorSyncService.dropsActions()`: true while
  a desync waits for its resync, while the resync runs, while history is
  recovered, mid-handover and before a cold join's snapshot (exactly the
  windows `submitNumbered` drops in). The scene's `actionsHeld()` reads it
  for any co-op floor, the floor host's included. A step
  is refused in `DungeonPlayer` like a wall bump (the leader turns, nothing
  is rolled or spent), a swing by `swingGate` (`'refuse'`), and a menu pick
  (a wait, an item, a throw, an attack) by `DungeonActionService`'s input
  gate before it reaches a prompt or the buffer. Each says
  `story.party.log.action-held` once per hold. It is narrower than
  `isCatchingUp()` on purpose: ordinary replay of a teammate's turn queues an
  intent behind it rather than dropping it, so a step during one is not
  refused. A host-combat strike still refuses for the whole of
  `isCatchingUp()`, as ticket 7 built it.
- **A revive is never silently lost** (doc 39 §2.12 Q3, re-decided). The
  Reviver Seed leaves the bag when the revive is sent, so the scene keeps a
  ledger (`pendingRevives`) and the seed comes back with one keyed line
  whenever the request will never get a verdict:
  - it could not be queued at all (`reviveTeammate` returns false on a
    desynced floor), at once;
  - a snapshot covered its seq without the verdict reaching us
    (`onReviveUnanswered`): still down in the snapshot is a refund, up is
    read as the revive having worked. `FloorSyncService` tracks its own
    revives by outbox PAYLOAD, which survives a handover's renumbering. The
    ordered path never needs this, because the host orders the receipt after
    the verdict;
  - the floor changed with it still in the outbox (`refundUnansweredRevives`
    at the next floor build): the outbox went with the floor.

  Not at the outbox's give-up itself, because since doc 39's rework a
  given-up intent stays in the outbox and is resent once the snapshot lands:
  a refund then would duplicate the seed when the late `peerRevived` arrives.
  The give-up's end states are the three above, a delivery, or a desync whose
  resync is another snapshot. Lines: `story.party.log.revive-unanswered`
  (and `-full` when the bag cannot take it back); a refusal keeps
  `revive-refunded`. Thrown and dropped items follow the same rule since
  2026-12-15 (#6482): they come back when the intent they rode never
  reached the host, with `dungeon.log.mp.refunded` (doc 39 §2.12, §3.1).
- A host that has no living copy of the target resolves a miss-on-nothing,
  logged, rather than acking silently.
- **Resync on mismatch:** each non-host client compares its local enemy
  copies to `state.enemies` (HP, alive) on the reconcile tick and takes the
  host's. The roster repair's "our own unordered kills" exclusion goes, since
  a peer never kills locally any more (ticket 7).

  As built: `takeHostEnemyVitals` runs on the reconcile tick before the
  roster repair. A living copy takes the host's HP; a copy at 0 HP the host
  has standing gets back up; one the host has at 0 but not yet defeated is
  left to its defeat. A body gone altogether is the repair's to rebuild,
  now without the exclusion; `placeSharedEnemy` still holds off while our
  own `defeatEnemy` for it sits unacknowledged in the outbox (a trap's
  kill, the one kill a peer still makes on its own board).

### §4.7 Level and stat parity (tickets 4–6)

- **Only a dungeon recommended for Lv 70+ has a cap to share (owner,
  2026-10-06; doc 02 §3.1).** Below `BALANCE.firstClearCapMinRecommendedLevel`
  `firstClearLevelCap` returns null whatever the records say, so an uncleared
  member, a silent one (§5.1) and a late joiner (§5.2) cap nobody there. The
  exchange below still runs and may still send `hostFirstClear`; it is
  harmless, because every client derives the cap from the same function.
  Everything else in this section is about the dungeons that cap.
- **The run has one cap.** The starter collects every connected member's
  `cleared` through the existing mission-plan exchange
  (`collectMissionOffers`, `party-session.service.ts:2370-2394`). It sends
  `hostFirstClear: true` when **any** member, itself included, has not cleared
  the dungeon, or did not answer (§5). The field keeps its name, so an older
  follower obeys it unchanged. Every client derives the same cap number from
  the dungeon def. Resume runs the same collection, so `PmdRunState` needs no
  field (no schema bump).
- **The host resolves with the sheet, clamped to that cap** (§4.3). So a
  client that entered uncapped by mistake still hits at the cap on every
  screen, and the mp log says so.

### §4.8 Animation cues: which event carries which (tickets 6–8)

| Cue | Carried by |
|---|---|
| swing, VFX, hit/miss/crit sound | `strikeResolved.strikes[]` (timing from `hitDelayMs` / `animMs`) |
| damage number, enemy blink, enemy faint, status puff, stat arrow | `strikeResolved.strikes[].hits` |
| teammate blink + number when an enemy hits them | `enemyActed.hits` with `targetPeerId`: every client, not only the target |
| teammate faint | `peerFainted` → a faint on the ghost, then dim |
| teammate status puff / one-shot stat arrow | `strikeResolved.self` / `enemyActed.hits`; presence `st`/`stg` stay the persistent badge |
| item throw | `peerThrew` + a throw animation on the ghost; the thrown item's damage comes from `itemUsed.hits` on the timeline |
| item use, eating | `itemUsed` (+ `peerCue {eat}`) |
| level-up, mega | `peerCue` |
| emote | unchanged (party chat) |

As built (ticket 8, throws and hand-offs):

- **Who goes to the host.** On a host-combat floor (`hostResolvesCombat()`
  or `strikesViaHost()`, the floor host's own throws included) a throw whose
  flight reaches anything the host owns — an enemy, an escort — is sent as
  `throwItem` with `sheet: combatSheetOf(leader)`, the facing, and
  `hitDelayMs`/`animMs` = the whirl (`ITEM_THROW_LAUNCH_MS`). The item leaves
  the bag at decision time. A revive seed on a body, a catch and a miss on
  the thrower's own board stay local: they are about bags and teammates.
  A teammate on a piercing line is still reached from the thrower
  (`itemHitPeer`), as before.
- **The host.** `FloorHost.throwItem` admits it like a strike (refusals
  answer `strikeRefused`) and calls the scene's `resolveThrow`: the sheet on a
  DETACHED mirror at the thrower's ordered tile, `resolvePartyThrow` on the
  action's sub-stream, through `ItemUseHandler.resolveHostThrow` — the same
  `itemThrowPath`, `thrownItemDamage` (Power Pitcher and the Pierce Band off the sheet) and
  effect executors (`executeSync`) a local throw uses. It orders ONE
  `itemUsed` (`action: 'throw'`, `direction`, `at`, `flight` with the
  flight's own `impactMs`, `hits` with `hpAfter`/`fainted`/`status`/`boosts`/
  `heal`/`displacement`, `log`, `hitDelayMs`, and `impactMs` = whirl +
  flight), then the KOs and their aftermath (`strikeAftermath`, shared with
  `resolvedStrike`). A warp's move is not announced as an `enemyActed` ahead
  of it: it rides the hit's `displacement`, and the reducer moves the
  shared copy with it.
- **Every screen** (`renderThrownItem`): on the thrower's attack timeline,
  a teammate's ghost turns and plays `Throw`; the flight starts when the
  throw lets go and follows the outcome's geometry; at the landing the hit's
  number, blink, statuses and the log land, and a displaced enemy is drawn
  on its new tile (the grid took it on arrival). The thrower predicts only
  the whirl, waits for the outcome, and its turn ends at the landing.
  `BALANCE.strikeOutcomeTimeoutMs` or a refusal print
  `dungeon.log.party.throw-lost`; a refusal gives the item back.
- **Kills.** The non-host thrower's kill is ordered like its strike kills.
  The floor host's OWN throw kills are settled from the ordered
  `enemyDefeated` too (`FloorSyncService.ownThrowKills`), since its engine
  only wrote their HP.
- **A throw the host saw land on nothing** comes back with no hits and the
  `throw-landed` line; its thrower puts the item down on the flight's end
  (`thrownItemRestingAt`), so the drop is ordered once.
- **A throw that stays local** (the floor, a wall, a catch, a body) goes on
  the wire as its whirl STARTS (`ItemUseHandler.announceThrow` →
  `TurnEngine.onLocalThrow` → `DungeonScene.announceOwnThrow`): `throwItem`
  without a sheet, with the thrower's own `flight` and `hitDelayMs`, as the
  turn's mirror (`itemOnWire`, so the commit sends nothing more; a throw
  that never flew mirrors as `wait`). `FloorHost.validate` passes both to
  `peerThrew`, and `renderPeerThrow` plays it on the same three beats as
  `renderThrownItem` (`swingThrowingGhost`, `flyThrownItem`). Until
  2026-10-06 it went at the turn's COMMIT, after the thrower's whole flight
  and after the drop it ends in, so every other screen got the item on the
  floor first and no throw at all (owner playtest 2026-10-06).
- **The ground item waits for the landing.** A drop is reported at the
  THROWER's landing, which can be earlier than an observer's (its ghost was
  still walking, the throw reached it late). `landPeerDrop` puts a
  teammate's drop down after their `outcomeDelayMs` — the landing of the
  throw on OUR timeline — never while it is in the air. A snatch of that
  tile, or a ledger sync, before then cancels it (`dropsInFlight`).
  `coop-throw-visuals.spec.ts` holds the order on the screen that did not
  throw: hit, miss, empty floor, by either the host or a guest.
- **`give`.** An equip (`ITEM_GIVEN` on the leader) and a throw a teammate
  catches send a non-spending `peerCue {cue: 'give', itemKey,
  targetPeerId?}`; every other screen logs `dungeon.log.party.peer-gave` /
  `peer-holds`.
- **Thrown damage is item damage.** It is `throwable.damage` × Power
  Pitcher, not a level formula, so the sheet moves it through its IQ skills
  (and its held item and Pierce Hurler through the flight), not its level.
  The one exception is a held Pierce Band (#7681, 2026-12-23): the sheet's
  `level` and `heldItem` then raise it (`thrownDamageFromHeldItem`).
- **Cures and levels.** A hit also carries `cured` (the statuses it took
  off: a thrown Lum Berry, or one a new status superseded) and `levelAfter`
  (the level it left the body at: a thrown Doom Seed), measured by
  `hitFrom` like the rest. Off the host, `landStrikeHit` hands both to
  `TurnEngine.applyReplicatedEnemyChange` on arrival. That runs before the
  HP clamp, because a level up moves max HP, and it is silent, since the
  event's log carries the lines. The status row a cure changed is redrawn
  at the landing (`StatusEngine.cure(…, { redraw: false })`). Neither field
  goes into `FloorSimState`: `EnemyLiveState.level` is the spawn level on
  purpose, and the floor never tracked enemy statuses.
- **Still the thrower's:** an older peer's sheet-less throw keeps
  `peerThrew` + `damageEnemy`/`defeatEnemy`. An older observer on a new
  host draws a throw's `itemUsed` without its flight, and without a cure or
  a level change (its parser drops fields it does not know). A STRIKE that
  cures its target (a fire move thawing it, Wake-Up Slap) does not carry
  `cured` yet: `replicatedHitsFromResults` builds its hits from the
  `CombatResult`, which has no field for it.
- **Expiry is the host's too** (ticket #1567). Only the host's engine ticks
  an enemy's statuses (a puppet's tick would drift host-owned HP), so
  before this a sleep or a hold ran out on the host and stayed on every
  other copy, badge and all. Now `StatusEngine.onRemoved` lets the host's
  `TurnEngine` note whatever comes off an enemy: the counter reaching zero,
  a wake or thaw on a hit, Hydration, Shed Skin, a cringe spent. At round
  end, before `onRoundCompleted`, `onEnemyStatusesEnded` sends the ones the
  enemy still lacks, as `enemyEffectSet {byPeerId: host, ended}`. Every
  other client's `endReplicatedEnemyStatuses` cures them, printing the
  status's own expiry line. A strike's missing `cured` (above) is covered
  by the same message, but a round late rather than at the landing, and
  the strike's own log has already printed the wake, so it prints twice
  there. `ended` is
  a field and not a new kind, so an older parser drops it instead of
  leaving a hole in the seq. Statuses the HOST alone ADDS still do not
  travel: Yawn's sleep, Bad Dreams' nightmare.

### §4.9 Remote movement smoothing (ticket 10)

Drive the ghost from the **ordered step stream** and let presence reconcile:

- Each `onPeerStepped(peerId, to)` appends to that ghost's step queue. The
  pure `GhostStepQueue` has an injected clock and a spec.
- The ghost walks the queue one tile at a time at the local walker's speed
  (`walkDurationMs` / `clampStepDurationMs`, `grid-walk.ts`), holding the walk
  cycle across queued steps.
- **Catch-up:** more than `BALANCE.ghostStepCatchUp` (2) queued steps speeds
  the tween up, capped. More than `BALANCE.ghostStepSnapTiles` (4) behind, or
  a step that is not adjacent to the queue's tail, snaps to the latest.
- **Presence becomes the back-stop:** facing and idle while the queue is
  empty, and a snap when presence and the queue's tail disagree for longer
  than `BALANCE.ghostStepDriftMs`.
- A swing waits for the queue to drain, replacing `glideEndsAt`.

This is interpolation of a committed, ordered stream rather than
extrapolation: grid steps are discrete and already sequenced, so there is
nothing to guess. Puppet enemies already replay per-step tweens from
`enemyActed` and are out of scope.

As built (`features/dungeon/lib/ghost-step-queue.ts`, drawn per frame by
`DungeonScene.driveGhosts`):

- The base pace is the WALK pace. Nothing on the wire says a teammate is
  holding Sprint, so the catch-up cap is `BALANCE.dungeonRunSpeedMultiplier`
  (4x): the speed doubles per step over `ghostStepCatchUp`, and a sprinting
  teammate is followed at their own pace instead of being snapped every few
  tiles.
- "Behind" counts the step in flight plus the ones waiting. A burst re-paces
  the step in flight and keeps its progress, so the catch-up never jumps.
- `ghostStepDriftMs` is 1000ms. Every step that arrives restarts the window,
  because presence (one hop) always runs a little ahead of the host-relayed
  stream while a teammate walks.
- Until the stream has said anything to a queue, presence is followed at
  once. Ghosts are rebuilt from presence on every floor, and the steps sent
  while the sprite loaded never reached them; without this a ghost spawned
  off a stale sample waited the whole drift window.
- `mp-two-clients.mjs --watch` diffs each ghost's drawn tile against the
  walker's own sprite (`dungeonGhosts().tileX/tileY` against `playerPos()`).
  Two 60s `--dungeon --walk` runs that crossed a floor change came out
  worst 0.93 and 1.00 tiles, none past the 4-tile bound.

### §4.10 Dead player and the stairs (ticket 1)

- **The downed receiver marks itself ready.** In the `onStairsVote` downed
  branch, `signalStairsReady(floor)` then `markStairsReady(selfId)`, signal
  first, because resolving tears the vote down.
- **The same applies when the player goes down while a vote is open.**
- A downed player **follows at once**, with no prompt (§5). Arrival already
  revives them at 1 HP (`dungeon.scene.ts:3759-3764`).

### §4.11 Migration

- **Mixed builds, per floor:**
  - A **new host** sets `FloorSimState.combat = 'host'` and still accepts
    `attack` / `damageEnemy` / `enemyEffect` / `defeatEnemy` from a peer that
    sends them (an older build), on today's handlers.
  - A **new peer** sends `strike` only when the floor says `combat: 'host'`.
    Under an older host it keeps today's outcome reports.
  - So no party has to be all-new, and no presence flag is needed.
  - The legacy path is deleted later, not by a child of this plan (Open
    items).
  - **As built (2026-12-14, #6466): the legacy path is deleted.** The client
    no longer reads `combat`. `strikesViaHost()` is every co-op non-host and
    `hostResolvesCombat()` every co-op host, so a floor without the stamp
    puts nobody back on `attack` and the outcome reports. A co-op host's
    strike always goes out as `strikeResolved`, so `hostReportStrikeHp` is
    gone, and so is the roster repair's legacy exclusion of our own unordered
    kills (§4.6). The specs that drove a legacy floor went with it.
  - **Still stamped, still on the wire.** Every co-op floor is stamped
    `combat: 'host'` (never a spar). The hash covers it, and the builds from
    before #6466 read it to pick the host's path. A build older than the
    stamp, which only resolved strikes itself, cannot host this one's strikes.
  - **What the floor host still accepts, and why.** Nothing in it is a
    strike's outcome report any more:
    - `attack` from a co-op peer: a cast refused before it reached the wire
      (sealed, locked, no PP). It resolved nothing and carries no `vfx`, and
      it is how that spent turn and its swing reach the round.
    - `damageEnemy`, `defeatEnemy` (with `byPlayer: false`) and
      `damageEscort`: a trap the peer set off on its own board
      (`applyTrapDamage`), whose damage and KO still replicate through these
      reports.
    - `enemyEffect`: an item's effect on an enemy outside any strike
      (`reportEnemyItemEffect`), the floor host's own included.
    - A spar keeps all of them as its owner-authoritative model (doc 25).
- **Goldens:**
  - `combat-replay.golden.spec.ts` must stay byte-identical. Solo never
    reaches the new path, and the host's peer resolution uses a scoped
    sub-stream.
  - Every combat ticket's acceptance includes `git diff --exit-code
    src/testing/goldens/combat-replay.golden.json` after `pnpm run test`.
  - Ticket 5 adds a second golden, `party-strike.golden.json`, pinning a
    seeded peer strike resolved on a host.
- **Sparring (doc 25) is out of scope.** Its owner-authoritative hit model
  stays. Ticket 7 enables host mode only on co-op floors
  (`!isSparringFloor()`).

### §4.12 Decoys (polish pass, 2026-11-18)

A decoy (Substitute / Decoy Maker, doc 30 §1.1) was spawned by whichever
engine resolved the move and never crossed the wire. On a host-combat floor
that engine is the floor host's for every caster (its own strikes, each
teammate's, each enemy turn), so only the host's board ever had one: a
teammate saw nothing, walked onto its tile, and aimed past it while the
host's enemies hit it.

- **The host's board is the source.** `standingDecoys` (`scenes/decoy-sync.ts`)
  lists the decoys standing there (`DecoyState`: id, tile, side, HP, level).
- **The list rides existing ordered events**, never a new kind: an older
  client would drop an unknown kind, leave a hole in its seq and recover
  history over it forever. It is an optional `decoys` field on
  `strikeResolved`, `itemUsed`, `enemyActed` and, as the back-stop,
  `roundAdvanced` (`DECOY_CARRIER_KINDS`). `FloorSyncService.withHostDecoys`
  adds it in `broadcastAndApply` on a host-combat floor, only while a decoy
  stands, plus once more, empty, after the last one falls. The journal
  records the decorated event, so a history page carries it too. An older
  client drops the field and keeps its seq; the parse drops a malformed list
  and keeps the event.
- **Every other board follows it.** `onDecoysSynced` → `syncDecoys` →
  `reconcileDecoys`: a decoy it lacks is stood up with the host's id on the
  host's tile (and the Substitute doll attached when the atlas lands), one it
  has takes the host's HP, and one the list no longer names has fallen.
  A tile held here (a ghost a step behind) waits for the next list. So a
  teammate's step is blocked by it, their aim and predicted particles meet
  it, and it vanishes when the host's copy falls.
- **Not reducer state.** Decoys stay out of `FloorSimState`, so the state
  hash and an older client's hash agree. A cold joiner sees a standing decoy
  at the next carrier (one a round at the latest).
- **Hits on a decoy** keep their old wire shape (an enemy-side decoy as
  `targetEnemyId`, a party one dropped by `replicatedHitsFromResults`), which
  no client's enemy lookup finds; the list carries its HP and its fall. A
  number over a teammate's decoy is not drawn.
- Sparring floors are unchanged: each client resolves its own moves there.
  The legacy co-op floor (no `combat: 'host'`) went in #6466 (§4.11).

## §5 Behavior decided by this run (the owner may override any)

1. **The cap's unknowns count as uncleared.** A member who doesn't answer the
   mission-plan request in `partyMissionPlanWaitMs`, or answers without
   `cleared` (an older build), counts as not having cleared it. The party
   enters capped. This errs toward the owner's "must not happen".
2. **A late joiner does not re-cap a run in progress.** An uncleared member
   who joins after the start is capped by their own record. The members
   already inside keep the cap they entered with. Re-capping bodies mid-floor
   (stats rebuilt under the player) was judged worse than the gap. It is the
   one case the owner's rule cannot meet without that.
3. **A downed player follows down the stairs immediately**, without a prompt.
   They cannot act, and arrival revives them.
4. **The attacker's own number waits for the host** (no optimistic number),
   per the ticket. Only the swing and particles are predicted.
5. **The puppet's HP-delta label is retired for strikes.** Every screen shows
   the hit's damage, the same number the attacker sees.

## §6 Tickets

| # | Deliverable | Depends on | Runs beside |
|---|---|---|---|
| 1 | Co-op floor fixes now: a KO whose HP lands first still faints, logs and pays (both directions); a downed player follows down the stairs at once | — | 2, 3, 10 is after it (same scene file) |
| 2 | Two-client probe `--combat` scenario + `__pmdTestApi.combatTrace()` | — | everything |
| 3 | Contracts: `strike`, `strikeResolved`, `strikeRefused`, `useItem`/`itemUsed`, `peerCue`, `CombatSheet`, `LogLine` validator, `FloorSimState.combat` + reducer, `MissionPlanResponse.cleared` | — | 1, 2 |
| 4 | The run's one first-clear cap: any uncleared member caps the party, on start and resume | 3 | 5, 10 |
| 5 | Host strike resolver (pure engine): sheet onto mirror, scoped sub-stream, captured outcome, second golden | 3 | 4, 10 |
| 6 | Host wiring: resolve `strike` on the floor host, broadcast `strikeResolved` for peers' AND the host's strikes, refuse with a reason, legacy handlers kept | 5 | 4 |
| 7 | Attacker + observer client: predicted swing, outcome on the event, timeline numbers/log/blink/faint, timeout, resync, doc 10 rule 3 | 6 | 4 |
| 8 | Items through the host: thrown-item damage, orbs on enemies, use/eat cues | 7 | — |
| 9 | Teammate animation cues: ghost blink/number/faint, status puff and stat arrow one-shots, throw pose, level-up and mega cues | 8 (scene file; no logical dependency) | — |
| 10 | Smooth remote walking from the ordered step stream | 1 (scene file) | 3, 4, 5 |

`dungeon.scene.ts` (9,944 lines) is touched by 1, 6, 7, 8, 9 and 10, and
`turn-engine.ts` by 1, 5–9. That chain is serial by construction. What runs
beside it is the pure work (2, 3, 4, 5) and anything off those two files.

### §6.1 Names shared by children

| Name | Owner ticket | Read by |
|---|---|---|
| `CombatSheet`, `strike`, `strikeResolved`, `strikeRefused`, `itemUsed`, `peerCue`, `ReplicatedHit.hpAfter/fainted`, `parseLogLine` | 3 | 5–9 |
| `FloorSimState.combat` (`'host' \| undefined`) | 3 | 6, 7 |
| `MissionPlanResponse.cleared` | 3 | 4 |
| `resolvePartyStrike(ctx, mirror, intent, { floorSeed, seq }, { localPeerId? })` → `{ direction, confused, strikes, self, log, defeats, extraPp }` (`turn-system/party-strike-resolver.ts`) and `applyCombatSheet(mirror, sheet, runCap?)` → `{ level, sentLevel, cap?, clamped }` (built: ticket 5) | 5 | 6, 8 |
| `HostStrikeOutcome`, `FloorHost.strike` / `resolvedStrike` / `strikeRefusal` (`floor-host.ts`); `FloorSyncService.onStrikeIntent` / `onStrikeResolved` / `onStrikeRefused`, `submitHostStrike`, `floorCombat()` / `hostResolvesCombat()`; `resolveHostedStrike` (`features/dungeon/scenes/host-strike.ts`); `strikeResolved.followUp` / `hitDelayMs` / `animMs` (built: ticket 6) | 6 | 7, 8 |
| `BALANCE.strikeOutcomeTimeoutMs` (5 s); `FloorSyncService.strikesViaHost()` / `submitStrike` / `abandonStrike` / `onOwnStrikeResolved` / `defeatReportPending`; `TurnEngine.strikesViaHost` / `onHostStrike` (`HostStrikeRequest` → `HostStrikeTicket`) / `applyOwnStrikeSelf`; `combatSheetOf` (`turn-system/combat-sheet.ts`); `predictStrikeVfx` (`turn-system/predicted-strike.ts`); `SwingGate` (`PlayerEntityAdapter.setSwingGate`); `applyReplicatedEnemyEffect(…, { quiet })` (built: ticket 7) | 7 | 8, 9 |
| `ItemUseHandler.sendThrow` (`HostThrowRequest` → `HostThrowTicket`), `resolveHostThrow`, `thrownItemDamage`, `thrownItemRestingAt`; `resolvePartyThrow` / `TurnEngine.resolvePartyThrow`; `FloorHost.throwItem` (`HostThrowOutcome`); `FloorSyncService.submitThrow` / `onThrowIntent` / `onThrowRefused`; `TurnEngine.displaceReplicatedEnemy`; `ITEM_THROW_LAUNCH_MS` / `itemThrowFlightMs` / `whirlThrower` (built: ticket 8) | 8 | 9 |
| `BALANCE.ghostStepCatchUp`, `ghostStepSnapTiles`, `ghostStepDriftMs` | 10 | 10 |
| `__pmdTestApi.combatTrace()` → per-client `{ labels: {entityId, damage}[], log: string[], enemies: {id, hp, alive}[] }` | 2 | 1, 4, 6–10 (probe) |

## §7 Found here, not in the request

- **The KO-order lookup bug (§1.3) is the live cause of "it survived", and
  it costs EXP both ways.** The floor host is never paid for a teammate's
  kills, and a non-host is never paid for the floor host's. It is a few lines
  and does not wait for the redesign (ticket 1).
- **The owner's "host" and the floor host are different people half the
  time.** The crown exists. The report's 23 is only possible on a
  non-floor-host.
- **Doc 39's outbox is built** for the floor channel. The operator's "no
  ack/retry" note predates 2026-09-25.
- `calculatePMDDamage` reads species + level, not `stats.atk`. Presence's
  `atk`/`spa` fields fold onto a mirror whose attack stats nothing reads for
  damage. Only defense-side and HP-fraction inputs use the live body.
- `mirrorStrikeToParty` sends negative HP for a KO'd enemy (`23 − 112`). The
  reducer stores it as is.
- `megaEvolve` sends no intent at all in a party (not even a `wait`), so it is
  a free action on the wire.
- An enemy's hit on teammate A shows no number on teammate B's screen.
- `onMissionPlanRequest` is answered only by `HubWorldScene`. A member
  standing in a district does not answer, so under §5.1 they count as
  uncleared. Ticket 4 moves the answer off the scene.
- doc 02 §3.1 and `first-clear-cap.ts:39-52` describe the per-client rule
  this replaces. Ticket 4 rewrites both.

## Open items

Checked against the code on 2026-12-12. All ten §6 tickets are built (the
provenance note); this is what the design still leaves undone.

- #6466 done: **Delete the legacy outcome-report path on co-op floors**
  (§4.11, 2026-12-14). No floor puts a peer back on `attack` and its outcome
  reports any more. The stamp stays on the wire for older builds, and the
  intent kinds the floor host still accepts carry no strike's outcome: §4.11
  lists each and what sends it.
