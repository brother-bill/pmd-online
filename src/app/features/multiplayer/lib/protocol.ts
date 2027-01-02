/**
 * Floor-host arbitration protocol (design doc 10 §2/§3).
 *
 * Non-hosts send INTENTS; the floor host validates them against its
 * authoritative state and broadcasts ordered EVENTS (seq-numbered).
 * Every sim — host included — applies events through the same pure
 * reducer (floor-state.ts), so identical event logs produce identical
 * states (the doc 11 sim-test invariant).
 *
 * Turn model (2026-07-15, DANGER-SCOPED round lockstep): rounds gate only
 * the ENGAGED players — anyone within DANGER_RANGE_TILES of an enemy
 * (shared-state positions), plus anyone who spent an action this round
 * (attacking engages you even from outside the radius). Engaged players
 * spend their allowance (1, or 2 with doubled travel speed) in any order;
 * when every engaged player has spent, the host emits `roundAdvanced` and
 * each client runs exactly one world tick (enemy + world phases).
 * Everyone else moves FREELY: out-of-combat steps neither spend nor wait,
 * and when nobody is engaged the world ticks after roughly one free step
 * per player so enemies keep wandering. Because "in combat" is derived
 * from shared state (never stored), combat starts and ENDS identically on
 * every screen — the moment the last in-range enemy dies, movement is
 * free again. Players who have LEFT the fight never gate it: a downed peer
 * (`peerFainted`) and a peer parked on the stairs waiting for the party
 * (`peerAtStairs`) are both off the combat grid and out of the round roster,
 * so a teammate still fighting keeps getting turns instead of waiting out the
 * backstop below once per round. The round timer is a generous AFK backstop
 * only — it
 * auto-waits laggards but NEVER drops them; floor membership is
 * presence-driven (a peer leaves the round roster only when their
 * presence says hub, or they disconnected).
 *
 * Combat authority (2026-07-14): the HOST resolves every enemy attack —
 * targets, accuracy, damage roll, crit, secondary effects — and
 * broadcasts the outcome as `hits` on the `enemyActed` event. Non-host
 * clients apply those numbers verbatim (each client applies REAL damage
 * only to its own player; teammate hits render cosmetically and presence
 * re-syncs their HP). Re-rolling combat per client was the root cause of
 * split-brain HP/targets ("Ember hurt the enemy on one screen only").
 *
 * SPARRING (2026-09-10, doc 25 §4–§6) rides this same spine rather than
 * forking it: a match is a floor with `teams` on it. With teams present the
 * floor is an ARENA — everyone seated is engaged every round, so turn order
 * is the plain round lockstep above with no proximity test — and peer hits
 * become the point rather than an accident of confusion. Player-vs-player
 * damage keeps the co-op authority rule exactly (doc 19 §5.1): the attacker
 * computes it, the TARGET'S OWNER applies it. That is cheatable inside a
 * code-shared party and is accepted as such — a spar produces a record that
 * says *claimed*, never a standing, and there is no ranked mode.
 *
 * A FINGERPRINT CONSUMES NO SEQ. This is the one statement of the rule, and
 * it is a rule of the seq'd-log pattern rather than of this channel: the
 * floor (`FloorHost.stateHashEvent`) and the Play Yard tables
 * (`TableHost.hashEvent`, `seq-table.ts`) both follow it, and a third channel
 * that adopts the shape inherits it. A `stateHash` event is stamped with the
 * seq of the last ORDERED event (`nextSeq - 1`), never a fresh one, because
 * the desync checker reads a hash without applying it — so a hash with its
 * own seq advances nobody's state, and the next real event then reads as a
 * gap. On the floor that was a "lost event" after every quiet period and an
 * endless snapshot-request loop every 5s; on a table it is `hasTableGap`
 * firing on a stream that lost nothing. Hence, everywhere: a reducer does not
 * apply a hash, a gap detector does not count one, the event journal does not
 * record one, and a history replay page may not contain one.
 *
 * Everything here must stay JSON-serializable and free of Angular/Phaser.
 */

import type { ScenePhase } from './scene-sync';
import type { Mission } from '@singularity/pmd-contracts';
import type { PMDBeamShape } from '../../../shared/lib/pokemon-data';
import type { PresenceLocation } from '../../../shared/config/scene-registry';
import type { DojoRuleset } from './dojo-ruleset';
import type { DungeonMissionPlan } from '../../../shared/lib/mission-ledger/run-missions';
import type { LogLine } from '../../../shared/lib/log-line/log-line';
import type { LateNumber } from '../../../shared/lib/registry/late-number';
import type { NoRunNumberWord } from '../../../shared/lib/registry/run-number';
import type { DungeonWeather } from '../../../shared/config/dungeon-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ExclusiveType } from '../../../shared/config/exclusive-items/exclusive-effects';
import type { LayoutSource } from '../../../shared/lib/run-seeds/run-seeds';
import type { ExclusiveBagEntry } from '../../../shared/lib/items/exclusive-bag-set';
import type { FloorTaken } from '../../../shared/lib/floor-taken/floor-taken';
import type { FloorBoostOffer, FloorBoosts } from '../../../shared/lib/items/exclusive-floor-boosts';

export interface GridPos {
    x: number;
    y: number;
}

/**
 * Which orders of the Pit's dungeons this build lays, and what it puts on
 * their floors (doc 106 §5.3), as presence says it (`PeerPresence.pov`). Two
 * members whose numbers differ would stand on different floors, so it goes up
 * with every new rule and with every change to `BALANCE.pitOrder.floorStrength`,
 * `PIT_GUARDIAN_STRENGTH`, the mini bosses (`BALANCE.pitMiniBoss`, its switch
 * too) or the days pmd-contracts deals again (`PIT_RESHUFFLED_DAYS`).
 *
 * 2: mini bosses on the runs in the order of the day. The releases that say 1
 * know the order and have none, so a party with one of them plays the main
 * quest's order, where nobody has any (`DungeonRunService.miniBosses`).
 */
export const PIT_ORDER_VERSION = 2;

/**
 * Shared-seed run start (doc 10 §2): the starter broadcasts it, every
 * follower generates the identical dungeon from it. Lives here with the
 * other wire payloads rather than inside `PartySessionService` because the
 * parse gate (`parse.ts`) has to name the shape it is validating, and a
 * second declaration of one wire shape is how two copies drift apart.
 */
export interface RunStartPayload {
    dungeonId: string;
    runSeed: number;
    /** Starter-generated identity shared by run starts and late rejoiners. */
    runId?: string;
    /** Starter-negotiated choice support; absent means guardian-template compatibility. */
    partyVoteVersion?: number;
    /** Resume floor — followers must land where the resumer parked (doc 05 §4). */
    floor?: number;
    /**
     * The party stands in the boss arena, and `floor` is the arena's number: a
     * whereabouts answer, or the resume of a Pit run parked on a trial it is
     * still owed. The number alone does not say so (a Pit run whose trial has
     * paid resumes on an ordinary floor of the same number), and a
     * rejoiner who built an ordinary floor there took the whole party out of
     * the fight by its stairs (player report 2026-12-24). `floorTaken` is then
     * the floor BEHIND the arena's, the one a park in it comes back on. Never
     * sent as `false`; absent from a build that predates it, where a floor one
     * past the last is read as the arena (`DungeonRunService.isArenaFloor`).
     */
    arena?: true;
    /**
     * The starter's contents salt, fresh for every run (owner 2026-12-06
     * for rescues and resumes, 2026-12-10 for every run;
     * `features/dungeon/lib/floor-contents.ts`): the floors keep the seed's
     * layout and Pokémon, and every member rolls the same fresh items and
     * shiny coats on them. Absent means the run replays them (an authored
     * run, or a starter on an older build); a positive int32 otherwise
     * (`freshContentsSalt`).
     */
    contentsSalt?: number;
    /**
     * The salt the run's shiny COATS roll on, when it is not `contentsSalt`:
     * the server's number for the run (`numberKey`), or the coats a parked
     * run's resume kept (owner 2026-12-19, epic #85,
     * `DungeonRunService.coatSalt`) while its items roll again. Absent means
     * the coats roll on `contentsSalt`; a positive int32 otherwise. A member
     * on a build that predates `numberKey` rolls the same coats from it.
     */
    coatSalt?: number;
    /**
     * The key of the run's number (doc 28 §3.1.4), which every member names
     * when it opens its own run. Absent means the run has none: its starter
     * is signed out, got no answer in time, or is on a build that predates
     * the field.
     */
    numberKey?: string;
    /**
     * The run has no number because its starter has no account, which each
     * member's game says at the start. Absent for a run with a number, one
     * that got none for another reason, and a starter from before the field.
     */
    noAccount?: true;
    /**
     * Any other reason the run has no number (`NoRunNumber`), so every member
     * is told the starter's. Absent for a run with a number, for `noAccount`,
     * on a resume, and from a starter that predates the field.
     */
    noNumber?: NoRunNumberWord;
    /**
     * The number the run was given on its way, for its floors from
     * `fromFloor` on (`LateNumberMessage`). `coatSalt` and `numberKey` are the
     * ones of the floor this says the party is on, so a build from before the
     * field rolls that floor's coats. Absent: none came.
     */
    lateNumber?: LateNumber;
    /**
     * The first game day a run without a number may ask for one on its way
     * (`numberAskDay`), so whoever hosts by then knows. Absent: it does not.
     */
    numberAskDay?: string;
    /**
     * Expeditions only: the run's public seed and how `runSeed` came from it
     * (doc 87 §9.2.3). `runSeed` is already the LAYOUT seed, so a follower
     * never asks the server; these only give it the starter's Share seed
     * line. Sent together or not at all; absent (a starter on an older
     * build, or another run mode) means `runSeed` played offline, and an
     * `'offline'` word always names `runSeed` as its public seed.
     */
    publicSeed?: number;
    layoutSource?: LayoutSource;
    /** The run starter's accepted missions here — the party's shared missions. */
    missions?: Mission[];
    /** Union of every party member's compatible accepted missions. */
    missionPlan?: DungeonMissionPlan;
    /**
     * Raid runs only: the ISO week the STARTER resolved. A follower whose own
     * resolution disagrees (offline fallback, skewed clock) must sit out —
     * same seed + different boss is a split-brain fight.
     */
    raidWeekKey?: string;
    /**
     * Expeditions only: the run's starter OR some member it asked has not
     * cleared this dungeon (or did not say), so the WHOLE party enters under
     * the first-clear cap (doc 02 §3.1, doc 55 §4.7, owner 2026-10-05) — a
     * member who has cleared it included. The name predates the any-member
     * rule and is kept so an older follower obeys it unchanged. Absent means
     * every member asked has cleared it, or the starter is on a build that
     * predates the field; either way each member's own clear record decides.
     * Never sent as `false`.
     */
    hostFirstClear?: true;
    /**
     * Story in a party (doc 68 §3.8): the boss beat the STARTER's save plays
     * on this dungeon's boss floor, so every follower plays the same scene
     * and witnesses it (`features/story/lib/party-story.ts`). `''` means the
     * starter's save plays none. Absent means a starter on a build that
     * predates the field: each member's own save decides, as before.
     */
    storyBeat?: string;
    /**
     * Story in a party, mid-run (doc 70 §8.1): the floor encounters (a
     * mochi-bound mini-boss, the dreaming star) due on the STARTER's save in
     * this dungeon, each staged on its own floor by every member
     * (`floorEncounterBeat`). `[]` means none. Absent means a starter on a
     * build that predates the field: nobody in the party stages one.
     */
    storyFloors?: string[];
    /**
     * What the team's bags raise on this run's floors (doc 88 §8, EX-6d):
     * likelier Hidden Stairs, likelier Kecleon Shops. The starter works it
     * out once, and every member and rejoiner builds with it, because a
     * floor built with another chance is another floor. Absent means none,
     * as from a starter on an older build. Never sent empty.
     */
    floorBoosts?: FloorBoosts;
    /**
     * Resumes only: what the run took on `floor` before it was parked, the
     * rooms off its stairs included (`floor-taken.ts`). The starter's parked
     * record is THE record: every member builds the floor from it, whoever
     * the floor host turns out to be, and a member's own parked copy of the
     * run gives way to it. Without it only the starter's floor was short,
     * and a teammate took the same items again (owner 2026-12-23). Absent
     * means a fresh start or a starter on an older build: a member then has
     * only its own parked record, as before.
     */
    floorTaken?: FloorTaken;
    /**
     * The Pit only: the mini boss of `floor` has already fallen on this run
     * (doc 103 §6), so whoever comes in builds the floor without it, its
     * stairs open, and is paid nothing for it. Never sent as `false`.
     * A build that predates it stands one up, and the floor host's roster
     * takes it away again.
     */
    miniBossDown?: true;
    /**
     * The Pit only: the order its dungeons come in (doc 106 §5.3), the rule
     * and the game day the run began on, so nobody looks at their own clock.
     * Absent means the main quest's order, as from a starter on an older
     * build. A run that names one is told only to members who lay the same
     * floors (`PeerPresence.pov`).
     */
    pitDay?: string;
    pitRule?: number;
    /**
     * What every member works the run's shortcuts out from (doc 105 §7).
     * Absent means a starter on an older build, and then the run has no
     * shortcuts, whatever this member's own rank is.
     */
    shortcuts?: RunShortcuts;
}

/** The run's shortcuts as its starter tells the party (doc 105 §4, §7). */
export interface RunShortcuts {
    /**
     * The rank tier the run's odds go by, for everybody: that of the player
     * who set out, raised by their clears of the dungeon (`shortcutRankTier`).
     */
    rankTier: number;
    /** Floors the run's shortcuts have skipped so far; 0 before the first. */
    skipped: number;
    /** The floor the last shortcut came out on; 0 before the first. */
    landing: number;
}

/**
 * A number that came while the party was under way (doc 28 §3.1.4), agreed on
 * floor by floor before anybody rolls a coat from it (`LateRunNumber`):
 *
 * - `offer`: the floor host has one; `ready`: this member can still take it;
 * - `go`: everybody can, so everybody does; `armed`: this member has.
 *
 * Every step names the whole number, so none depends on another having come.
 */
export interface LateNumberMessage extends LateNumber {
    step: LateNumberStep;
    runId: string;
}

export const LATE_NUMBER_STEPS = ['offer', 'ready', 'go', 'armed'] as const;
export type LateNumberStep = (typeof LATE_NUMBER_STEPS)[number];
/** Its Trystero action (12 bytes at most). */
export const LATE_NUMBER_ACTION = 'lateNumber';

/** Starter asks every connected member for accepted jobs in one dungeon. */
export interface MissionPlanRequest {
    requestId: number;
    dungeonId: string;
}

/** A member's owner-authored contribution to the plan. */
export interface MissionPlanResponse extends MissionPlanRequest {
    missions: Mission[];
    /**
     * Has this member cleared the dungeon (doc 55 §4.7)? The starter caps the
     * whole party when ANY member has not. A new build always sends it;
     * absent (an older build) counts as not cleared (doc 55 §5.1).
     */
    cleared?: boolean;
    /**
     * This member's leader and the exclusive items in its bag that change a
     * floor (doc 88 §8, EX-6d), for the starter to work out the run's
     * `floorBoosts`. Absent on an older build,
     * and then neither its bag nor its leader counts.
     */
    floorOffer?: FloorBoostOffer;
}

/**
 * "What are you doing right now?" — the answer a peer gives someone who has
 * just (re)joined the party (owner, 2026-09-21: "If rejoining and the other
 * player(s) are in a dungeon, it should load you into the dungeon again …
 * if the players are in a hub world, it should just send them to the hub").
 *
 * Deliberately NOT derived from the joiner's own last scene: the party may
 * have descended two floors or gone home while they were away, so where to
 * go is a question for the people who are already there.
 *
 * Presence already carries `location`/`floor`, but presence cannot say which
 * DUNGEON or on what SEED — the three things a follower needs to build an
 * identical floor. So the dungeon answer is a `runStart` payload, which is
 * exactly what `followPartyRun` already knows how to obey.
 */
export interface PartyWhereabouts {
    location: PresenceLocation;
    /** The run to follow; absent means "not in a dungeon" (go to the hub). */
    run?: RunStartPayload;
}

/**
 * A party invite (doc 50 §7a.2, `pInvite`): the inviter's CURRENT share code,
 * sent to one world peer and never broadcast (the relay strikes a `pInvite`
 * without `to`). It rides the world only; the party room never carries it.
 * `v` versions the invite itself, so a later shape can be told apart.
 */
export interface PartyInvitePayload {
    [key: string]: string | number;
    c: string;
    v: 1;
}

/**
 * The answers to an invite (`pInviteRe`, §7a.2). `busy` and a silent
 * `decline` (the inviter is muted) are sent without asking the invitee;
 * `full` follows a `refusedFull` on accepting.
 */
export const PARTY_INVITE_REPLIES = ['accept', 'decline', 'busy', 'full'] as const;
export type PartyInviteReply = (typeof PARTY_INVITE_REPLIES)[number];

export interface PartyInviteReplyPayload {
    [key: string]: string;
    r: PartyInviteReply;
}

/**
 * A visitor on an older client saved a friend plot, which this game no longer
 * has. Nothing sends it; the room still opens the channel to drop what comes,
 * since Trystero queues a message whose channel nobody made.
 */
export const PLOT_DIRTY_ACTION = 'plotDirty';

/**
 * A visitor watered a flower on the plot they are visiting live (v2, doc 31
 * §2.4), told to the OWNER only — party-only, targeted, and never on Zosma's
 * `WORLD_ACTIONS`. A REQUEST, not a write (MP-1): the owner's client checks
 * the sender is standing on its plot and that the bed is a flower, then
 * waters it and counts the friend (`GardenService.waterForVisitor`). The id
 * is inside Trystero's 12-byte cap.
 */
export const GARDEN_WATER_ACTION = 'gardenWater';

export interface GardenWaterPayload {
    [key: string]: string;
    roomId: string;
    instanceId: string;
}

/**
 * A player's exclusive set (doc 88 §3 Co-op, §9 Q2; doc 91 §6, EX-1e): the
 * exclusive items in their bag, so every screen's bag hook helps the whole
 * team with the party's items. Party-only, and never on Zosma's
 * `WORLD_ACTIONS` or in `WORLD_PRESENCE_KEYS`.
 *
 * A message sent on CHANGE, not a presence field: presence goes out every
 * 100 ms, and a set is up to `MAX_EXCLUSIVE_BAG_ENTRIES` entries that change
 * a few times a run. It is broadcast when the set changes, and sent to one
 * peer, targeted, when that peer joins or rejoins (`onPeerJoin`), so a late
 * joiner hears it without asking. An older peer sends none, which reads as
 * an empty set. The id is inside Trystero's 12-byte cap.
 */
export const EXCLUSIVE_SET_ACTION = 'exSet';

export interface ExclusiveSetPayload {
    /** The set (`exclusiveBagEntries`), read only through `parseExclusiveBagSet`. */
    set: ExclusiveBagEntry[];
    /**
     * The roster id of the sender's leader, absent for none: the floor host
     * asks the egg test of the sender's mirror with it (doc 91 §6), against
     * the sender's own egg entries only. Roster ids already cross in those
     * entries; this names which one the mirror is.
     */
    leader?: string;
}

/**
 * Sparring opener (design doc 25 §6), broadcast runStart-style rather than
 * as a seq-numbered floor event: every seat needs the seed, ruleset and
 * seat order BEFORE the arena floor exists, exactly like a shared-seed run
 * start. Once the floor is built, teams and match state live in the reducer
 * and ride snapshots, so a late spectator resyncs into the same match.
 */
export interface DojoStartPayload {
    /** Binds this arena to its pre-match pool; absent for ordinary spars. */
    bettingPoolId?: string;
    seed: number;
    ruleset: DojoRuleset;
    /** Seated fighters, in seat order — teams derive from this (teamsForSeats). */
    seats: string[];
    /**
     * The lobby nonce every seat's seal was made over (doc 62 §10.2e). A
     * legacy opener never sends it and a legacy receiver ignores it; a dsv
     * receiver requires it to equal its own current nonce.
     */
    n?: string;
    /**
     * peerId → `declDigest` of the seal each seat fights under, so every
     * client enters the same frozen fighters. Same legacy rule as `n`.
     */
    seals?: Record<string, string>;
}

/** Longest seat list any mode allows (FFA's eight), with room to spare. */
export const MAX_WIRE_SEATS = 16;

/**
 * One attested roster row's canonical JSON, plus the comma that separates it
 * from the next (doc 62 §10.2). MEASURED, not guessed:
 * `dojo-seal.spec.ts` builds a row with every field at its maximum — every
 * label at the wire's `MAX_ID_CHARS`, four moves, a 64-hex `mirrorHash`,
 * `dexNo` 1025, level 100 — and asserts its canonical JSON fits this.
 * It measured 547 + 1 on 2026-10-16.
 */
export const MAX_ATTESTED_ROW_JSON = 548;

/**
 * Ceiling on a seal's `att.payload` (base64 of the signed attestation):
 * 1 KiB of header (user, team name, dates, holder) plus a full roster of
 * maximal rows, base64-expanded. A real roster is far smaller; the point is
 * to refuse an unbounded string before anything decodes it.
 */
export const MAX_SEAL_ATTESTATION_B64 =
    4 * Math.ceil((1024 + BALANCE.rosterCap * MAX_ATTESTED_ROW_JSON) / 3);

// ─── intents (non-host → host) ───


/** Where a move that reached nobody ended (combat-result `ShotEnd`): a floor
 *  tile, and `wall` when a wall let it go no further. */
export interface PeerShotEnd extends GridPos {
    wall?: true;
}

/** Serializable move-VFX geometry (grid tiles) riding attack intents/events
 *  so observers replay the attacker's real particles — see combat-vfx.ts. */
export interface PeerVfxHit {
    particleKey?: string;
    fallbackKey?: string;
    animationType?: string;
    beamKey?: string;
    beamFallbackKey?: string;
    beamShape?: PMDBeamShape;
    /** `user`: played on the attacker only (combat-vfx `MoveVfxHit.anchor`). */
    anchor?: 'user';
    attacker?: GridPos;
    target?: GridPos;
    /** No `target`: where it ended. An older build sends none. */
    end?: PeerShotEnd;
}

/**
 * A strike's hit/miss/crit sound cues riding the attack (doc 51 §2), so an
 * observer plays the attacker's sounds at its hit frame — see `StrikeSfx`
 * in combat-vfx.ts.
 */
export interface PeerStrikeSfx {
    outcome?: 'hit' | 'miss';
    eff?: number;
    impactMs?: number;
    critMs?: number;
}

/**
 * The attack's own timeline (doc 51 §2, ticket 7): swing start → hit frame
 * and → animation end on the ATTACKER's sprite. Every observer runs the
 * strike on that shape from the moment it starts the swing
 * (`AttackTimeline`), so particles, sound, damage and faint land in the
 * attacker's order at the attacker's intervals.
 */
export interface PeerStrikeTiming {
    hitDelayMs?: number;
    animMs?: number;
    sfx?: PeerStrikeSfx;
}

/** The item action a host outcome is replaying on the actor's body. */
export const PEER_ITEM_ACTIONS = ['use', 'eat', 'give', 'throw'] as const;
export type PeerItemAction = (typeof PEER_ITEM_ACTIONS)[number];

/** The resolved flight of a thrown item, in floor tiles. */
export interface PeerItemFlight {
    from: GridPos;
    to: GridPos;
    pierce: boolean;
    /** Flight duration from launch to impact, when the host measured it. */
    impactMs?: number;
}

/** A host-resolved move of a hit target, in floor tiles. */
export interface PeerDisplacement {
    from: GridPos;
    to: GridPos;
}

/**
 * The attacker's body as the host's resolver reads it (doc 55 §4.2), riding
 * a `strike` (and optionally a `useItem`). The host folds it onto its mirror
 * of that peer before it resolves, so the numbers come from the attacker's
 * real body and not from presence's partial copy.
 *
 * Every field is optional: the host keeps whatever its mirror already holds
 * for a field the sheet leaves out, and ticket 5 (the resolver) may add the
 * fields `combat-resolver.ts` / `pmd-damage.ts` turn out to read. Numbers
 * are CLAMPED by `parseCombatSheet` rather than refused, so an honest body
 * always arrives; the host still clamps `level` to the run's cap itself.
 */
export interface CombatSheet {
    species?: string;
    /** 'Mega' | 'Mega-X' | 'Mega-Y' while mega-evolved (`DungeonEntity.megaForme`). */
    megaForme?: string;
    /**
     * The forme a move switched the body into (`DungeonEntity.formeSpecies`:
     * Relic Song's 'Meloetta-Pirouette'), sent only while it is in one. The
     * one field whose absence is not "keep the mirror's": a sheet without it
     * is a body in its species' base forme, which is also what every build
     * from before it sends. `parseCombatSheet` keeps only a forme the
     * battle-formes table names, and `applyCombatSheet` only one of the
     * sheet's own species.
     */
    formeSpecies?: string;
    level?: number;
    /** First-clear cap the body entered under (`EntityStats.levelCap`). */
    levelCap?: number;
    hp?: number;
    maxHp?: number;
    atk?: number;
    def?: number;
    spAtk?: number;
    spDef?: number;
    speed?: number;
    ability?: string;
    /**
     * The body's second ability (Explorers of Sky gives both). Read only
     * alongside `ability`: a sheet that names `ability` and leaves this out
     * says the body has one.
     */
    secondAbility?: string;
    /**
     * The one ability an ability swap left the body holding for the floor
     * (`EntityStats.abilityOverride`, #6486 part 17: Mummy, Trace and the
     * rest), in place of `ability` and `secondAbility`, sent only while it
     * holds one. Whole, like `formeSpecies`: a sheet without it is a body
     * holding its own abilities, which is also what every build from before
     * it sends. `parseCombatSheet` keeps only an ability the dex knows.
     */
    abilityOverride?: string;
    /**
     * The one type a bag item turned the body into (AI Brooch, doc 88 §8
     * EX-6g; `EntityStats.typeShift`), sent only while it has one. Whole, like
     * `formeSpecies`: a sheet without it is a body with its own types, which
     * is also what every build from before it sends. `parseCombatSheet` keeps
     * only one of the 18 types.
     */
    typeShift?: ExclusiveType;
    heldItem?: string;
    /** The IQ skills the resolver consults, by name (`IQ_SKILLS`). */
    iqSkills?: string[];
    /** Active status conditions (StatusType names). */
    statuses?: string[];
    /** Absolute PMD stat stages, 0–20 with 10 neutral (`PMDStatStages`). */
    statStages?: Record<string, number>;
    /**
     * The team's Belly as the strike left (Belly Drum reads it: no effect at
     * 1 or less). Only the team carries one; absent keeps the mirror's.
     */
    belly?: number;
    /** Flat vitamin / band bonuses (`EntityStats.combatBonuses`). */
    combatBonuses?: Partial<Record<'atk' | 'def' | 'spAtk' | 'spDef', number>>;
    gender?: 'M' | 'F';
    /** PMD travel speed, 0.5 (half) to 4 (quad). */
    travelSpeed?: number;
    /**
     * The moveset, in slot order, and its link flags (doc 30 §1.6): what the
     * host derives a LINKED chain from (`chainForMove`), the same way the
     * attacker's own engine does. Added by ticket 5.
     */
    moves?: string[];
    moveLinks?: boolean[];
    /**
     * The two-turn move this body is mid-charge on (`EntityStats.charging`):
     * a `strike` naming it is the release, which skips the charge. Absent
     * leaves the host's own record of the charge turn. Added by ticket 5.
     */
    charging?: string;
    /**
     * The damage memory (`EntityStats.lastDamageTaken`): the freshest hit
     * this body took, by category. Added by ticket 5. `bide` — what the body
     * stored while it waited — rides ONLY the Bide release's own strike
     * (`combatSheetOf`): a host built before it existed refuses a sheet that
     * carries it, so no other strike may.
     */
    lastDamageTaken?: { physical?: number; special?: number; bide?: number };
    /** IQ points (`EntityStats.iq`): Return and Frustration's damage. */
    iq?: number;
    /** Stockpile's stocks (`EntityStats.stockpile`), 0–3: Spit Up's power. */
    stockpile?: number;
    /**
     * The body's last move failed (`EntityStats.lastMoveFailed`): Stomping
     * Tantrum's power. Sent only when true; absent is a last move that worked.
     */
    lastMoveFailed?: boolean;
    /**
     * The hits the body has taken on this floor (`EntityStats.hitsTaken`):
     * Rage Fist's power. Sent only when above 0; the host clamps it to the
     * hits the power reads (`PMD_VARIABLE_DAMAGE.hitsTakenMaxHits`).
     */
    hitsTaken?: number;
    /**
     * Which of `moves` the body has cast on this floor before this strike
     * (`EntityStats.movesUsed`): Last Resort works once every other one is
     * here. Sent only when there is one. A sheet without it is a body that
     * has used none, which is also what every build from before it sends.
     */
    movesUsed?: string[];
    /**
     * One of the body's stats rose this turn on its owner's game (an item, a
     * trap, a hit it took there): the floor host notes it on the mirror, so
     * a foe's Alluring Voice or Burning Jealousy lays its status (doc 83
     * §3.11, #7114). A raise the host resolved itself it has noted already.
     * Sent only when true; absent is no raise. A host built before it
     * ignores it.
     */
    statsRose?: boolean;
    /**
     * Each move's PP after this strike paid for it, in `moves`' slot order:
     * Trump Card's power. The owner spends PP; the host only reads it.
     */
    pp?: { current: number; max: number }[];
    /**
     * Each move's rank (doc 87 §6), 1 to 5, in `moves`' slot order, as `pp`
     * rides: the owner's own team's ranks, never pooled with the party's.
     * The host resolves the move's power and accuracy at it; the max PP a
     * rank adds is already in `pp.max`, which the owner computes. Sent only
     * when a slot stands above rank 1.
     *
     * Whole, like `formeSpecies`: a sheet without it is every move at rank
     * 1, which is also what every build from before it sends, and a host
     * from before it ignores it, so a mixed party resolves without a
     * desync. `parseCombatSheet` clamps each entry to 1..5 and drops slots
     * past `MAX_MOVES` rather than refusing the sheet; a sealed arena seat
     * (doc 62) never carries it (`sealCombatSheet`).
     */
    moveRanks?: number[];
}

/** What the host's resolution did to the ACTOR's own body (recoil, drain, Rest). */
export interface PeerSelfEffect {
    damage?: number;
    heal?: number;
    status?: string[];
    boosts?: Record<string, number>;
    /** Stockpile's count after the strike (Stockpile stores, Spit Up spends). */
    stockpile?: number;
    /** Whether the strike's move failed, when that changed the body's record (`lastMoveFailed`). */
    lastMoveFailed?: boolean;
    /** Afflictions the strike took off the attacker (Refresh, Take Heart). */
    cured?: string[];
    /** The team's Belly after the strike (Belly Drum); the owner keeps the Belly. */
    belly?: number;
    /** The attacker now bears a Grudge for the floor (the move Grudge). */
    grudge?: boolean;
    /**
     * The attacker's moves the strike got sealed for the floor (doc 88 §8
     * EX-6b: friendly fire on a teammate whose bag item seals). An older
     * owner ignores it and keeps the move.
     */
    sealed?: string[];
    /** The attacker warps (Teleport): its owner picks the tile on its own board. */
    warp?: boolean;
    /**
     * The forme species the strike left the attacker in, when it changed
     * (Relic Song: 'Meloetta-Pirouette', or 'Meloetta' going back). The host
     * re-forms its mirror as it resolves (`resolvePartyStrike`) and records
     * the result here; the owner re-forms its own body to it
     * (`TurnEngine.applyOwnStrikeSelf`).
     */
    forme?: string;
    /**
     * The ability an ability swap left the attacker holding for the floor,
     * when the strike changed it (#6486, part 17: its contact hit on a
     * Mummy, a Lingering Aroma or a Wandering Spirit). The host changes its
     * mirror as it resolves (`resolvePartyStrike`) and records it here; the
     * owner gives its own body the same (`TurnEngine.applyOwnStrikeSelf`).
     * An older owner ignores it, and its next sheet says it holds its own.
     */
    ability?: string;
    /**
     * The strike RAISED one of the attacker's stats (doc 83 §3.11): the
     * host's engine noted a raise on the mirror as it resolved
     * (`noteStageRaises`). Absent when `boosts` only copied, swapped or stole
     * stages (Psych Up, Spectral Thief), which set them rather than raise
     * them. The owner notes the raise on its own engine only when this says
     * so (`TurnEngine.applyOwnStrikeSelf`), so its next strike's
     * `CombatSheet.statsRose` agrees with the host's record. A host built
     * before this never sends it, and its own record already holds the raise.
     */
    statsRose?: true;
}

/** One swing of a resolved action: its particles, its sound, what it hit. */
export interface ResolvedStrike {
    vfx: PeerVfxHit[];
    sfx?: PeerStrikeSfx;
    hits: ReplicatedHit[];
}

/**
 * Non-spending animation cues a peer raises for its own body (doc 55 §4.8):
 * a level-up, a mega evolution, eating, a give, and a move's forme change
 * (`formeChange`, Relic Song; its `forme` is the forme species it is in now).
 */
export const PEER_CUES = ['levelUp', 'megaEvolve', 'eat', 'give', 'formeChange'] as const;
export type PeerCue = (typeof PEER_CUES)[number];

/**
 * Why the host would not resolve a `strike` (doc 55 §4.3): the attacker had
 * no action left this round, was down, was parked on the stairs, or sent a
 * body the host would not accept.
 */
export const STRIKE_REFUSALS = ['allowance', 'downed', 'atStairs', 'sheet'] as const;
export type StrikeRefusal = (typeof STRIKE_REFUSALS)[number];

/**
 * The party leaving a Pit floor (doc 97 §5.3). `go` false: the vote is over
 * and the party waits for an open move decision. `go` true: it leaves, on
 * this one ordered event, so everybody goes or nobody does.
 */
export interface PartyLeave extends PartyExit {
    go: boolean;
}

/**
 * What a choosing player's client tells a waiting party (doc 97 §5.2): the
 * seconds left before the choice closes by itself, `NOTE_WAITING` while they
 * are there and no time is running, or `NOTE_AWAY` as it closes.
 */
export type MoveWaitNote = number;
export const NOTE_WAITING = 0;
export const NOTE_AWAY = -1;
/** The longest time left a note may claim. A bound for the parser, not a rule. */
export const MAX_NOTE_SECONDS = 600;

/** One way out of a place: both halves are 0 or a `DETOUR_WIRE_CODE`. */
export interface PartyExit {
    /** The stairs taken: 0 the exit, else the detour they lead to. */
    secret: number;
    /**
     * Where the party stood: 0 the floor itself, else the detour room. A room
     * between floor N and N+1 keeps N's number, so the number alone would let
     * the word that took the party INTO the room take somebody out of it.
     */
    from: number;
    /**
     * The floor a shortcut comes out on (doc 105 §7). Absent is the ordinary
     * way down, one floor. A build from before it drops the field and would
     * go down one floor while the others jump, so it is sent only while
     * `PartySessionService.supportsShortcuts` says the whole party reads it.
     */
    landing?: number;
}

/**
 * Can the party leave `floor` this way? A shortcut goes down, and only from
 * the exit's own stairs: with a detour's code it would name two ways out.
 */
export function landsBelow({ secret, landing }: PartyExit, floor: number): boolean {
    return landing === undefined || (secret === 0 && landing > floor);
}

/**
 * Is this about leaving a Pit floor rather than the stairs themselves (doc 97
 * §5.3)? `FloorSyncService` runs these beside its queue.
 */
export function isExitWord(message: FloorIntent | FloorEventBody): boolean {
    return (message.kind === 'stairsWait' || message.kind === 'peerAtStairs') &&
        (message.deciding !== undefined || message.leave !== undefined);
}

export type FloorIntent =
    /** roomIndex: sender-computed room at `to` (0xFF corridor). spd: the
     *  sender's live actions-per-round allowance (travel speed, 1..2).
     *  `swap`: the sender traded places with the calm shopkeeper on `to`.
     *  `swapOffer`: the sender walked into the TEAMMATE on `to` and bumped
     *  (owner 2026-11-06) — not a step, and no action spent. The host keeps
     *  it as an offer, and when that teammate walks back into the sender in
     *  the same round it orders the mutual swap, spending both turns
     *  (`FloorHost`, doc 10 §3.1). An older host reads it as a plain step
     *  into an occupied tile and refuses it, which is the same bump.
     *  `ashore`: Unstuck's last step (owner 2027-01-02) — nobody on this floor
     *  has any way to the stairs, by our count of ourselves and everybody's
     *  presence (`PeerPresence.cof`), so set us down on `to`, our nearest
     *  ground with a way there. Not a step: our body waits for the order,
     *  and it spends our action wherever we stand (`FloorHost.comeAshore`).
     *  Sent only while every teammate here advertises `cof`.
     *  `via`: the free steps this move stands for, in order, before `to`
     *  (doc 39 §2.5.1, at most `MOVE_VIA_MAX`). An unacknowledged free step
     *  in the sender's outbox is rewritten to land where the newest one
     *  does, carrying its own tile and every later one here, so a resend
     *  delivers the whole walk as one move. Its seq stands for the next
     *  `via.length` seqs too: the host advances its watermark over them. */
    | { kind: 'move'; to: GridPos; roomIndex?: number; spd?: number; swap?: boolean; swapOffer?: boolean; ashore?: boolean; via?: GridPos[] }
    /**
     * One of our strikes, sent at its hit frame with the geometry it just
     * resolved (doc 51 §1). The first strike of a turn IS the turn: it spends
     * allowance. `followUp` marks every later strike of that same turn — a
     * multi-hit move's next hit, a linked chain's next move, an Extra Striker
     * swing — which the host fans out for the particles and never charges.
     *
     * A spar's strike (doc 25), and the floor host's own on a co-op floor
     * (`submitHostStrike`, which comes out as `strikeResolved`). A co-op
     * peer's strike is a `strike`; it sends `attack` only for a cast refused
     * before it reached the wire (sealed, locked, no PP), which resolved
     * nothing and carries no `vfx`, so the swing and the spent turn reach
     * the round (doc 55 §4.11).
     */
    | ({
          kind: 'attack';
          direction: string;
          moveName: string;
          spd?: number;
          vfx?: PeerVfxHit[];
          followUp?: boolean;
      } & PeerStrikeTiming)
    /**
     * I walked onto a floor item and took it. SNATCH arbitration (owner
     * ruling 2026-09-21): the first claim the host resolves wins, whoever
     * sent it — the host's own pickups are claims against the same ledger.
     *
     * Re-sendable by design. Peer→host intents have no ack, so a lost claim
     * would otherwise leave a peer holding an item the host still believes
     * is on the floor; `FloorSyncService` re-asserts an unconfirmed claim
     * until the ordered `itemClaimed` comes back, and the host answers a
     * repeat with the SAME verdict (see `FloorHost.validate`).
     */
    | {
          kind: 'claimItem';
          at: GridPos;
          itemKey: string;
          missionId?: string;
          /** Nobody picked it up: a Pokémon trap turned it into a Pokémon.
           *  The claim is the same; only the pickup sound stays off. */
          consumed?: boolean;
      }
    /**
     * I own the accepted find-item mission whose sole copy is temporarily
     * held by its helper claimant. Used only after every owner transport id
     * negotiated at run start has disappeared; the accepted ledger remains
     * the client-side proof after a reconnect receives a new Trystero id.
     */
    | { kind: 'adoptMissionItem'; missionId: string }
    | { kind: 'reviveTeammate'; targetPeerId: string }
    /** My thrown item struck a teammate — the owner applies its real effect. */
    | { kind: 'itemHitPeer'; targetPeerId: string; itemKey: string }
    /**
     * My move landed on another player where nobody else resolves it: a
     * spar's hits (doc 25). Same owner-authority rule as itemHitPeer: I
     * resolved it against my cosmetic mirror of them, only their client can
     * make it real. On a co-op floor the floor host's `strikeResolved`
     * carries the hit instead. An older host's parse drops the effects it
     * does not know (`PeerHit`), and orders the rest.
     */
    | ({
          kind: 'attackHitPeer';
          targetPeerId: string;
          moveName?: string;
          /** Move VFX geometry, so observers replay the real particles. */
          vfx?: PeerVfxHit[];
          /**
           * Attacker's SPEED stat (not the round allowance `spd` other
           * intents carry). Sparring buffers a round's peer hits and flushes
           * them fastest-first (doc 25 §6) so two swings in the same round
           * resolve identically everywhere; co-op friendly fire ignores it.
           */
          speed?: number;
      } & PeerHit)
    /**
     * Sparring: I went down. Owner-authoritative like every other HP fact —
     * but the host cross-checks it against its presence view (hp <= 0)
     * before ordering `peerFainted`, so a seat cannot concede someone else's
     * fighter or fake its own KO to end a losing match early.
     */
    | { kind: 'faint'; by?: string }
    /** Sparring: I give. Always accepted — leaving is never blocked. */
    | { kind: 'forfeit' }
    /**
     * My sim resolved this enemy's KO. `byPlayer` says whether one of MY
     * bodies (leader or ally) did it, rather than a trap or another enemy
     * — the host pays the floor's EXP roster only for a kill the team
     * earned, which is the rule a solo run has always played by. Absent (an
     * older peer) reads as a team kill, i.e. exactly what it meant before.
     */
    | { kind: 'defeatEnemy'; enemyId: string; byPlayer?: boolean }
    /** My hit landed on an enemy — the host applies it to the authoritative copy. */
    | { kind: 'damageEnemy'; enemyId: string; damage: number }
    /** My sim damaged the shared mission escort — the host applies the hit. */
    | { kind: 'damageEscort'; escortId: string; damage: number }
    /** My move inflicted status/stat-stage effects on an enemy — the host
     *  (and every other client) applies them to their copy. Stat stages
     *  feed damage calc, so an unsynced Screech would split-brain damage. */
    | {
          kind: 'enemyEffect';
          enemyId: string;
          status?: string[];
          boosts?: Record<string, number>;
      }
    /**
     * I threw an item. The sheet is optional for older hosts; host-combat
     * throws include it so damage and secondary effects resolve once, on the
     * floor host, just like a `strike`.
     *
     * One WITHOUT a sheet is a throw that met nothing the host owns (the
     * floor, a wall, a teammate's catch), sent as the thrower's whirl starts:
     * `flight` is where it really went and `hitDelayMs` the whirl, so every
     * screen plays the wind-up, then the flight, then the landing — and the
     * ground item, which the thrower reports at its landing, after them.
     */
    | {
          kind: 'throwItem';
          direction: string;
          itemKey: string;
          spd?: number;
          sheet?: CombatSheet;
          flight?: PeerItemFlight;
          hitDelayMs?: number;
          animMs?: number;
      }
    /**
     * An item left my bag onto the floor (Trip trap, full-bag swap). Costs no
     * action — it's a consequence of one already spent. Without this the
     * stack existed on the dropper's client only: teammates saw an empty
     * tile and could never pick it up.
     *
     * `catcher`: the peer a thrown item was handed to (doc 06 §3.6) — their
     * client picks it up on arrival. The item is on the floor either way,
     * so a catcher who is gone, full or never hears of it loses nothing.
     *
     * `boxFoe`: a Treasure Box's foe (`floor-item-wire.ts`).
     *
     * `spawned`: the floor made it (what a beaten foe left), so it is no
     * player's goods (`party-goods.ts`). Absent, it left a player's bag, and
     * the host refuses an item a trade refuses.
     */
    | {
          kind: 'dropItem';
          at: GridPos;
          itemKey: string;
          count?: number;
          catcher?: string;
          boxFoe?: string;
          spawned?: true;
      }
    /**
     * I walked out of the floor's Kecleon shop with unpaid wares (doc 30
     * §1.3). Costs no action — it is a consequence of a step already spent —
     * and carries NO item or money: the host derives the value from the
     * shared shop claims, while the thief's bag remains owner-authoritative.
     * `cause` 'assault' is an older build's only: there a hit on the keeper
     * turned the shop, and that build has already turned its own.
     */
    | { kind: 'kecleonTheft'; cause?: 'unpaid' | 'assault' }
    /**
     * One of my party's allies (a roster ally, or the escort the host
     * simulates) walked into the calm Kecleon shopkeeper and they traded
     * places (owner 2026-10-05): he stood on `from` and stands on `to` now.
     * Allies are not in shared state, so this carries only his half. Costs
     * no action — the ally's step was the round's, not the player's. The
     * host orders it as an `enemyActed` step with `swap`; refused, it
     * re-asserts the tile he is really on, which trades the ally back.
     */
    | { kind: 'shopkeeperSwap'; from: GridPos; to: GridPos }
    /**
     * The owner has resolved some or all of their host-visible Kecleon debt.
     * Payment settles every held ware. A return names the original shelf
     * tiles that were physically restored; sticky/consumed wares stay owed.
     */
    | {
          kind: 'kecleonCheckout';
          action: 'paid' | 'returned';
          items?: GridPos[];
          transactionId?: number;
      }
    /**
     * I am standing on the stairs waiting for the party (or I am back in the
     * fight). Costs no action — it is a consequence of the step that already
     * spent one — and it is the only thing about a stairs wait the floor has
     * to AGREE on: a waiter is off every client's combat grid already
     * (`enterStairsWait` removes the adapter, teammates drop the mirror), but
     * until the host ordered it, shared state still counted them as a live
     * round participant. Re-sendable like every other unacked intent (see
     * the generic floor intent outbox).
     */
    | {
          kind: 'stairsWait';
          waiting: boolean;
          /** Floor that owns the transition; absent for mixed-build peers. */
          floor?: number;
          /**
           * Monotonic per-sender, per-floor transition number. A retry keeps
           * the same id; stepping off and back on allocates new ids. This is
           * deliberately scoped to stairs until doc 39's generic intent
           * envelope lands: a delayed "on" must not overwrite a newer "off".
           * Absent only for mixed-build compatibility.
           */
          transitionId?: number;
          /**
           * "I have a move decision open" (Pit, doc 97 §5.3), or, false, no
           * longer. It rides this kind rather than one of its own because a
           * host from before it drops a kind it does not know, and the hole
           * that leaves in our numbered intents stops every later one. Sent
           * with no `transitionId`, such a host reads the message as the
           * stairs flag we already have and acknowledges it. Never on the
           * same message as a real stairs report, or as `leave`.
           */
          deciding?: boolean;
          /**
           * With `deciding: true`: what is open is Kangaskhan's restock (doc
           * 104 §6), not a move. Only the words differ, so a build from
           * before it drops this and waits as it does for a move.
           */
          restock?: boolean;
          /** With `deciding: true`, while the party waits for it. */
          note?: MoveWaitNote;
          /**
           * "My stairs vote is over: may the party leave?" (doc 97 §5.3),
           * with the stairs it was for. Carried like `deciding`.
           */
          leave?: PartyExit;
      }
    /**
     * A trap on this floor resolved under something of mine (doc 30 §1.2).
     *
     * Costs no action — the step that carried the stepper onto it already
     * spent one — and it is a REPORT, not a request: whoever resolved the
     * trap has already run it locally, exactly like a KO report. What the
     * floor needs to agree on is the TILE (it is revealed now, or it is gone
     * for good) and, when the thing it fired on is a shared entity, the
     * effect it left behind.
     *
     * Every outcome travels, the fail-to-trigger ones included: a trap a
     * floater drifted over or a Trap Seer sensed is revealed on the
     * reporter's floor, so it has to be revealed on everyone's or the party
     * disagrees about what is visible — and a SMASHED trap is not on the
     * floor any more, which is the one trap fact a teammate can walk into.
     */
    | {
          kind: 'trapSprung';
          /**
           * Per-sender, per-FLOOR report counter (1-based) — the dedupe key.
           *
           * A sprung trap is NOT naturally idempotent: it stays armed and
           * fires again for the next thing that steps on it (2026-09-22), so
           * "same tile, same trap" cannot tell a re-send from a second
           * spring. Doc 39 §2.2 will eventually number every intent on the
           * envelope; until then this is that rule for the one kind that
           * needs it, and the host dedupes on `FloorSimState.trapReports`.
           */
          reportId: number;
          at: GridPos;
          trapType: string;
          outcome: TrapOutcome;
          /** The PLAYER it fired on — their own client resolved it. */
          targetPeerId?: string;
          /** The replicated ENEMY it fired on (host-resolved enemy steps). */
          targetEnemyId?: string;
          /** Resolved statuses, for a shared target (see `trapResolved`). */
          status?: string[];
          /** Resolved stat-stage / travel-speed deltas, for a shared target. */
          boosts?: Record<string, number>;
      }
    /**
     * I broke the wall on `at` (a breakable wall, already checked against my
     * own floor with `canBreakWall`). A REPORT, like `trapSprung`: costs no
     * action, since whatever broke it already spent one.
     *
     * Re-sendable by design, for `claimItem`'s reason: peer→host intents
     * have no ack, so a lost report would leave a hole in the wall on one
     * screen only. Breaking is naturally idempotent (a broken wall stays
     * broken), so unlike `trapSprung` it needs no watermark: the host
     * answers a repeat for a key already broken with nothing.
     */
    | { kind: 'breakWall'; at: GridPos }
    /**
     * My action, spent on nothing the room has to see. `chargeLost`: my
     * statuses took the turn, and the two-turn move I was charging with it
     * (doc 83 §3.8), so the host's copy of my body lets go of it too. An older
     * host ignores the flag and keeps that copy's charge until my next strike.
     */
    | { kind: 'wait'; spd?: number; chargeLost?: true }
    /**
     * Host-authoritative combat (doc 55 §4.2): one of my actions, sent at
     * DECISION (swing start), for the floor host to resolve. The envelope's
     * `seq` is the action id that `strikeResolved` / `strikeRefused` answer.
     * `moveName` absent is the regular attack. Every co-op peer's strike,
     * never a spar's: the legacy `attack` and its outcome reports for an
     * unstamped floor went in #6466 (doc 55 §4.11).
     *
     * `struggle`: the attacker had no PP left and Struggles. It still goes
     * as the regular attack (no `moveName`), which is how the host resolves
     * it, but for EXP it is a move (owner 2026-12-07), so the host must not
     * call it `regular`. An older peer leaves it off.
     *
     * `paidMoves`: `moveName` heads a linked chain, and these are the moves of
     * it the attacker had PP for and paid, in cast order. The host casts
     * exactly those. The sheet cannot say it: its `pp` is what was left after
     * paying, so 0 is a dry move or a last point just spent. At most
     * `BALANCE.maxLinkedMoves`, each on the sheet's `moves`. An older peer
     * leaves it off, and the host casts every link; an older host ignores it.
     */
    | {
          kind: 'strike';
          moveName?: string;
          struggle?: true;
          paidMoves?: string[];
          direction: string;
          spd?: number;
          sheet: CombatSheet;
          hitDelayMs?: number;
          animMs?: number;
      }
    /**
     * I used a bag item, for the host to resolve what it does to shared
     * targets (doc 55 §4.2). `target` is the peer the item is used on, for
     * the items that take a per-Pokémon target; absent means myself.
     */
    | {
          kind: 'useItem';
          itemKey: string;
          target?: string;
          /** Bag action/facing captured at commit time for host replay. */
          action?: PeerItemAction;
          direction?: string;
          spd?: number;
          sheet?: CombatSheet;
      }
    /** A non-spending animation cue for my own body (see `PEER_CUES`). */
    | {
          kind: 'peerCue';
          cue: PeerCue;
          level?: number;
          forme?: string;
          itemKey?: string;
          targetPeerId?: string;
      }
    /** A locally satisfied mission objective, ordered once by the host. */
    | { kind: 'completeMission'; missionId: string }
    /**
     * I answered Leave to a finished request's prompt (owner 2026-12-10):
     * my run is over and I am on my way out, while the rest of the party
     * plays on. The host takes me off the floor at once (`peerLeftFloor`,
     * `reason: 'leftRun'`) instead of holding the round for me until the
     * presence sweep proves I went home, and everyone says so in the log.
     * Never a vote: nobody else's run changes.
     */
    | { kind: 'leaveRun' };

/**
 * What a trap did when something finished a step on it (doc 30 §1.2).
 *
 * - `sprung` — it fired. The tile is revealed and STAYS armed.
 * - `revealed` — it was seen without going off: Trap Seer, Trap Avoider, or
 *   something airborne drifting over a ground trap. The fail-to-trigger
 *   outcome, and it still has to travel — a trap one client can see and
 *   another cannot is a trap the party cannot route around together.
 * - `smashed` — Trap Buster took it off the floor for good. The only outcome
 *   that REMOVES a trap; a sprung one is never used up.
 */
export type TrapOutcome = 'sprung' | 'revealed' | 'smashed';

export interface IntentEnvelope {
    from: string;
    /** Origin floor; absent only for mixed-build peers. */
    floor?: number;
    intent: FloorIntent;
    /** Client's local time — the host's round timer references its own clock. */
    sentAt: number;
    /** Per-sender, per-floor sequence. Absent only for mixed-build peers. */
    seq?: number;
}

// ─── events (host → everyone, ordered) ───

export type FloorEventBody =
    /** Highest contiguous intent received from each sender. */
    | { kind: 'intentsSeen'; through: Record<string, number> }
    /**
     * `free`: a reposition that spends nothing. Volt Switch's trade between
     * two players, ordered right behind its `strikeResolved` (both halves),
     * and what an older host sent the player a teammate walked through.
     * `swap`: one half of a MUTUAL swap the host matched (doc 10 §3.1):
     * neither client moved on its own, so the mover's client walks this
     * step when it arrives, and it spends that player's turn like any step.
     * `ashore`: the host set this player down by Unstuck's last step. It is
     * `free` too, and the `peerWaited` behind it spends the action, so a
     * build that does not know the word still moves the same body.
     * `via`: the free steps a collapsed `move` intent carried, in order,
     * before `to` (doc 39 §2.5.1). Every client fires its per-step tile
     * triggers on each of them, then on `to`, as if each were its own event.
     */
    | { kind: 'peerMoved'; peerId: string; to: GridPos; roomIndex?: number; spd?: number; free?: boolean; swap?: boolean; ashore?: boolean; via?: GridPos[] }
    /** `followUp`: a later strike of a turn already spent (see the `attack` intent). */
    | ({
          kind: 'peerActed';
          peerId: string;
          direction: string;
          moveName: string;
          spd?: number;
          vfx?: PeerVfxHit[];
          followUp?: boolean;
      } & PeerStrikeTiming)
    /**
     * A peer passed their action: an explicit wait, or — `timedOut` — the
     * host resolved a turn they sat on past `BALANCE.coopTurnTimeoutMs`.
     * `chargeLost`: as the `wait` intent says it.
     */
    | { kind: 'peerWaited'; peerId: string; spd?: number; timedOut?: true; chargeLost?: true }
    /** Everyone spent their allowance — run ONE world tick, start round+1. */
    | { kind: 'roundAdvanced'; round: number; decoys?: DecoyState[] }
    /**
     * The host resolved a claim: `peerId` got the item, everyone else
     * removes it from their floor. Broadcast for EVERY claim the host
     * settles — including its own, and including a repeat claim that lost
     * — so the ruling reaches the loser instead of only the winner.
     *
     * `instanceId` names WHICH item on that tile was won (see
     * `FloorItemInstance`): a claim that arrives after the tile has been
     * re-stocked by a drop must not retire the new stack.
     */
    | {
          kind: 'itemClaimed';
          peerId: string;
          at: GridPos;
          itemKey: string;
          instanceId: string;
          /** Exact staged find-item objective, absent for ordinary loot. */
          missionId?: string;
          /** One owner receives the sole physical item copy. */
          recipientPeerId?: string;
          /** No negotiated owner was online, so the claimant holds the copy in escrow. */
          ownerPending?: boolean;
          count?: number;
          shopPrice?: number;
          /** The claim's `consumed`: no pickup sound on any screen. */
          consumed?: boolean;
      }
    /** A reconnected accepted owner takes over a copy whose prior recipient is absent. */
    | { kind: 'missionItemAdopted'; missionId: string; recipientPeerId: string }
    | { kind: 'peerRevived'; peerId: string; byPeerId: string }
    /**
     * A `reviveTeammate` intent was refused: nobody is down under that id
     * (they already stood up, or the reviver's presence saw hp<=0 before the
     * host ordered anything). The twin of `itemClaimRejected` and for the
     * same reason — the reviver has ALREADY spent their Reviver Seed, so a
     * refusal has to be an EVENT rather than silence, or the seed is gone
     * for a revive that never happened.
     *
     * `byPeerId` is the reviver to refund; `peerId` is the body they aimed
     * at. Shared state is untouched (there was nothing to change), and every
     * other client ignores it.
     */
    | { kind: 'reviveRejected'; peerId: string; byPeerId: string }
    | { kind: 'peerItemApplied'; targetPeerId: string; byPeerId: string; itemKey: string }
    /** A teammate's attack hit another teammate — the TARGET's client
     *  applies the reported numbers (owner authority, see attackHitPeer). */
    | ({
          kind: 'peerAttackApplied';
          targetPeerId: string;
          byPeerId: string;
          moveName?: string;
          /** Same VFX payload `peerActed` carries — in a spar the peer hit
           *  IS the attack everyone watches, so it needs the real particles
           *  rather than the bare damage number. */
          vfx?: PeerVfxHit[];
      } & PeerHit)
    /**
     * Sparring (doc 25 §5): a seat went down. Host-ordered, and only after
     * the host confirmed hp <= 0 in its own presence view of that peer.
     */
    | { kind: 'peerFainted'; peerId: string; by?: string }
    /** Sparring: a seat gave up — by choice, or by the disconnect sweep. */
    | { kind: 'peerForfeited'; peerId: string; reason: 'quit' | 'disconnect' }
    /**
     * Sparring: the game is decided. `winnerTeam: null` is a real draw
     * (mutual KO, or tied team HP% at the limit) — never a coin flip.
     */
    | {
          kind: 'matchEnded';
          winnerTeam: string | null;
          reason: 'ko' | 'turnLimit' | 'forfeit';
          game: number;
      }
    /** Sparring: the next game of a best-of series begins on this round. */
    | { kind: 'matchRestarted'; game: number; round: number }
    /**
     * An enemy is dead, ordered (first claim wins). `participants` is the
     * host's frozen EXP roster for that enemy — every peer who was ever in
     * combat range of it while it lived or supported its fight from any
     * range (`ReplicatedHit.support`), plus the killer. Each client pays
     * its OWN leader (and that leader's allies) when it finds itself in the
     * list; nobody else's XP crosses the wire. Optional only for a peer on
     * an older build, whose events read as "the killer, and whoever this
     * client noticed itself".
     *
     * `regularOnly` is the host's frozen verdict from its regular-only EXP
     * ledger (`FloorSimState.enemyRegularOnly`, owner 2026-12-07): true when
     * every point of damage the enemy took came from regular attacks, which
     * pays `BALANCE.regularOnlyExpScale` of the award. Absent (an older
     * host) pays in full.
     */
    | {
          kind: 'enemyDefeated';
          enemyId: string;
          byPeerId: string;
          participants?: string[];
          regularOnly?: boolean;
      }
    | {
          kind: 'enemyReinforced';
          enemyId: string;
          species: string;
          level: number;
          at: GridPos;
          shiny?: boolean;
          /**
           * The floor's coat draw that made it shiny (`EnemyEntity.coatDraw`),
           * so every member records the shiny as taken once it is knocked out
           * (owner 2026-12-23). Absent: a plain one, or an older host.
           */
          coatDraw?: number;
      }
    /**
     * Host-authoritative enemy turn (doc 10 §2 upgrade): the host's sim is
     * the only one running enemy AI; every enemy move/attack is replayed on
     * non-host clients so positions, facing, and moves used stay identical.
     * Attacks carry the attacker's authoritative tile (`at`) plus the fully
     * resolved outcome (`hits`) — puppets apply these numbers, they never
     * re-roll targeting/accuracy/damage locally.
     */
    | {
          kind: 'enemyActed';
          enemyId: string;
          action: 'move' | 'attack';
          direction: string;
          to?: GridPos;
          moveName?: string;
          /** Attacker's tile when the action resolved (drift re-anchor). */
          at?: GridPos;
          /** Host-resolved outcome, one entry per target (attacks only). */
          hits?: ReplicatedHit[];
          /**
           * Where the attack ended on the host's board: its one target's
           * tile, or where it stopped with nobody hit. Drawing only, for a
           * replay with no body to draw it to. An older host sends none.
           */
          end?: PeerShotEnd;
          /**
           * The calm shopkeeper trading places with somebody who walked into
           * him (owner 2026-10-05) — a step the host's own sim never took,
           * so the HOST replays this one too. Idempotent where he already
           * stands; onto one of the replaying client's own allies, a trade.
           */
          swap?: boolean;
          /** The decoys standing once this action resolved (`DecoyState`). */
          decoys?: DecoyState[];
      }
    /** Authoritative enemy HP (host-applied damage from any peer). */
    /**
     * `byPeerId`: whose strike left it at this HP, when one did. An observer
     * holds that strike's damage number until its swing reaches the hit
     * (doc 51 §2); absent (round-end diff, a tick) draws on arrival.
     */
    | { kind: 'enemyHpSet'; enemyId: string; hp: number; byPeerId?: string }
    /** A host-simulated escort step, replayed by every other floor peer. */
    | { kind: 'escortMoved'; escortId: string; to: GridPos; direction: string }
    /** Authoritative escort HP after a host-simulated or peer-reported hit. */
    | { kind: 'escortHpSet'; escortId: string; hp: number }
    /** The escort was defeated; it will not be carried to another floor. */
    | { kind: 'escortDefeated'; escortId: string }
    /**
     * A Reviver Seed stood a defeated escort back up on the host's engine
     * (the seed question comes after the KO is ordered): it is alive again,
     * at `hp`, and is carried to the next floor like any living escort.
     */
    | { kind: 'escortRevived'; escortId: string; hp: number }
    /** Snapshot the living escorts that survive the upcoming floor rebuild. */
    | { kind: 'escortsCarried' }
    /** Ordered player-inflicted enemy status/stage effects — every client
     *  except the reporter applies them to its local enemy copy.
     *
     *  `ended` is the floor host's own report (`byPeerId` is the host):
     *  statuses its authoritative copy lost during the round — the counter
     *  ran out, a hit woke it, Shed Skin — which every other copy drops.
     *  Only the host ticks an enemy's statuses. A field rather than a kind
     *  of its own, so an older client parses the event and ignores it
     *  instead of finding a hole in the sequence. */
    | {
          kind: 'enemyEffectSet';
          enemyId: string;
          byPeerId: string;
          status?: string[];
          boosts?: Record<string, number>;
          ended?: string[];
      }
    /**
     * A peer threw an item that met nothing the host owns — replay it
     * (visual): the throw at once, the flight `hitDelayMs` later, along
     * `flight` when the thrower sent one (else from their tile, along our
     * own board's path).
     */
    | {
          kind: 'peerThrew';
          peerId: string;
          direction: string;
          itemKey: string;
          flight?: PeerItemFlight;
          hitDelayMs?: number;
          animMs?: number;
          impactMs?: number;
      }
    /**
     * A peer's item hit the floor — everyone else materializes it there.
     * The drop enters the claim ledger as a NEW instance, so it can be
     * snatched like any other item and the claim that retired whatever was
     * on that tile before cannot block it.
     */
    | {
          kind: 'itemDropped';
          byPeerId: string;
          at: GridPos;
          itemKey: string;
          count?: number;
          instanceId: string;
          /** The peer who catches it (see the `dropItem` intent). The host
           *  only names one who is on this floor and is not the thrower. */
          catcherPeerId?: string;
          /** A Treasure Box's foe (see the `dropItem` intent). */
          boxFoe?: string;
          /** The floor made it (see the `dropItem` intent). */
          spawned?: true;
      }
    /**
     * A move intent lost host arbitration (tile already taken, or the
     * sender was out of allowance). Shared state is untouched — the event
     * exists so the SENDER can roll back its optimistic local step to `at`
     * (the host's authoritative position for them). Everyone else ignores
     * it. Without this, the loser of a same-tile race kept its optimistic
     * position forever and drifted from every other screen.
     */
    | { kind: 'moveRejected'; peerId: string; at: GridPos; reason: 'occupied' | 'allowance' }
    /**
     * A pickup intent lost host arbitration: that floor item was claimed by
     * somebody else first. The twin of `moveRejected`, and for the same
     * reason — a refusal has to be an EVENT, not silence. Shared state is
     * untouched (the winning `itemClaimed` already retired the tile); the
     * event exists so the losing CLAIMANT rolls its optimistic pickup back.
     *
     * Silence worked only for a host refusing its own claim, which it could
     * see synchronously. A non-host's rejected claim produced nothing at all
     * on the wire, so that client kept the item it had already put in its
     * bag — which is how a thrown gift could be picked up twice, once by the
     * friend it was for and once by the thrower (owner report 2026-09-21).
     *
     * `outOfReach`: nobody took the item, the claimant was too far from it
     * (doc 100 §4.8). The pickup is rolled back and the item stays on every
     * floor. A build from before the field retires the tile, as it does for
     * a lost race.
     */
    | { kind: 'itemClaimRejected'; peerId: string; at: GridPos; itemKey: string; outOfReach?: true }
    /** Somebody robbed the floor's shop: every client turns its Kecleons
     *  hostile, and the host pours the wave in via enemyReinforced. */
    | { kind: 'shopTurnedHostile'; byPeerId: string; value?: number }
    /** Host-validated payment/return of the exact shop instances still owed. */
    | {
          kind: 'shopDebtSettled';
          peerId: string;
          action: 'paid' | 'returned';
          transactionId?: number;
          items: {
              at: GridPos;
              instanceId: string;
              itemKey: string;
              count: number;
              price: number;
          }[];
      }
    /**
     * A trap resolved, ordered for the whole floor (doc 30 §1.2 + doc 10 §2).
     *
     * The reporter has already run it on its own screen; everybody else
     * reveals the tile, draws it, and — for `smashed` — takes it off the
     * floor. `byPeerId`/`reportId` are the dedupe pair: the reducer no-ops a
     * report at or below `trapReports[byPeerId]`, which is what makes the
     * sender's generic outbox retry safe for an
     * outcome that is not idempotent.
     *
     * `status`/`boosts` are the RESOLVED effect, and they are applied by
     * every client except the reporter, to a SHARED target only
     * (`targetEnemyId`). They are never re-rolled locally: the gameplay RNG
     * streams stop being in lockstep the moment the host resolves an enemy
     * turn the puppets never draw for, so a trap's own `pick`/`randInt` on a
     * puppet would name a different stat. Same rule `ReplicatedHit` follows.
     *
     * HP is deliberately NOT here. Trap damage on an enemy already reaches
     * the floor through the one damage path there is — `enemyHpSet` from the
     * host, `damageEnemy` from a peer — and a second one would double it.
     */
    | {
          kind: 'trapResolved';
          byPeerId: string;
          reportId: number;
          at: GridPos;
          trapType: string;
          outcome: TrapOutcome;
          targetPeerId?: string;
          targetEnemyId?: string;
          status?: string[];
          boosts?: Record<string, number>;
      }
    /**
     * The floor's turn limit ran out (doc 30 §1.3). Carries nothing: the
     * counter is the shared floor clock and every client already has the
     * same number — what the party needs the host for is the DECISION that
     * the run is over now, ordered once, so two clients a round apart don't
     * settle two different collapses.
     */
    | { kind: 'windEjected' }
    /**
     * The floor's weather, as the floor host has it now (`SharedFloorWeather`):
     * the sky its arrival settled on (the seeded roll, overridden by the
     * weather abilities of every team on the floor and the enemies), a
     * weather move's, a Defog's clear, the end of a sky's turns. Host-only:
     * every other screen takes the floor's sky from here instead of working
     * it out, because the abilities that decide it belong to teams no one
     * screen holds. `announce` asks the screens to say it in the log (an
     * arrival, an ability); a move's sky is already said by its replay, and
     * an ending is silent, as it is solo. The reducer keeps it as
     * `FloorSimState.weather`, so a snapshot carries it to a cold joiner and
     * a migrated host inherits it.
     */
    | ({ kind: 'weatherSet'; announce?: true } & SharedFloorWeather)
    /**
     * A wall on this floor is open ground now (the `breakWall` intent).
     * `by` is the peer whose report the host ordered. The host does not know
     * terrain and does not pretend to: the breaker's client checked it. The
     * reducer adds the tile to `FloorSimState.brokenWalls` once; a repeat
     * still consumes its seq and changes nothing. An item buried in that wall
     * is ordinary floor loot under the same tile key from then on, so the
     * `claimItem` snatch arbitration covers it with no new kind.
     */
    | { kind: 'wallBroken'; at: GridPos; by: string }
    /**
     * The floor host moved the party's story scene (`scene-sync.ts`): the
     * boss floor's intro started or closed a dialogue batch, the fight
     * began, the guardian fell, the after-battle scene ended. Host-only: a
     * guest's own pace through the lines never moves it, and a guest enters
     * the fight or its outro only once this says the host has.
     */
    | { kind: 'scenePhase'; sceneId: string; phase: ScenePhase; step: number }
    /**
     * A peer parked on (or stepped off) the stairs while the party's vote
     * window runs. Host-ordered for the same reason `peerFainted` is: it
     * takes them out of the ROUND, and a round gate that two clients compute
     * from their own 100ms presence samples is a round that turns over on one
     * screen and not the other.
     */
    | {
          kind: 'peerAtStairs';
          peerId: string;
          waiting: boolean;
          /** Host-ordered echo/watermark of `stairsWait.transitionId`. */
          transitionId?: number;
          /**
           * This peer's move decision opened or closed (doc 97 §5.3). An
           * event with this field or `leave` says nothing about the stairs:
           * `waiting` only repeats what they are, so a build from before
           * either field applies it as no change and sees no gap.
           */
          deciding?: boolean;
          /** `stairsWait.restock`, as the host heard it. */
          restock?: boolean;
          /** What the others read about it (never kept in the floor's state). */
          note?: MoveWaitNote;
          /** The party's word on leaving this floor (`PartyLeave`). */
          leave?: PartyLeave;
      }
    /**
     * `reason: 'leftRun'`: the peer chose to leave the dungeon after a
     * finished request (their `leaveRun`). Absent for every other departure
     * (the presence sweep), and from an older host.
     */
    | { kind: 'peerLeftFloor'; peerId: string; reason?: 'leftRun' }
    | { kind: 'hostChanged'; hostId: string }
    /** Objective completion is floor state, so snapshots/replay retain it. */
    | { kind: 'missionCompleted'; missionId: string; byPeerId: string }
    /**
     * The host resolved a peer's `strike` (or its own), doc 55 §4.2. ONE
     * ordered outcome every screen renders identically, the host included:
     * `seq` is the strike intent's envelope seq, `at` the attacker's tile
     * when it resolved, `strikes` every swing of the action in order (a
     * multi-hit's count is a roll, so the host sends them all), `self` what
     * it did to the attacker's own body (applied by its owner), `log` the
     * resolver's lines. Each hit's `hpAfter` is the target's HP after it,
     * which the reducer writes into shared state. Spends the attacker's
     * action like `peerActed`, which it replaces for a host-resolved strike.
     * A KO still follows as its own `enemyDefeated`.
     *
     * `hitDelayMs` / `animMs` are the attacker's swing shape (doc 51 §2),
     * the same pair `peerActed` carries, so an observer plays every swing of
     * the event on the attacker's timeline. `followUp` marks a later swing
     * of a turn already spent: the floor host's OWN strikes resolve one
     * swing at a time in its engine, each at its own hit frame, so each is
     * its own event, and only the first spends (ticket 6).
     *
     * `regular`: the action was the REGULAR ATTACK, not a move and not
     * Struggle. `moveName` cannot say so, since the regular attack goes by
     * Tackle's name on the wire. Read by the regular-only EXP ledger
     * (`FloorSimState.enemyRegularOnly`); absent (a move, or an older host)
     * makes what it hurt pay in full.
     */
    | {
          kind: 'strikeResolved';
          peerId: string;
          seq: number;
          moveName: string;
          regular?: true;
          direction: string;
          at: GridPos;
          spd?: number;
          strikes: ResolvedStrike[];
          self?: PeerSelfEffect;
          log: LogLine[];
          hitDelayMs?: number;
          animMs?: number;
          followUp?: true;
          /** The decoys standing once this strike resolved (`DecoyState`). */
          decoys?: DecoyState[];
          /**
           * The moves of this action whose own swing took HP off a foe, once
           * each, in cast order (doc 87 §3.4, §6): a linked chain names each
           * link that did, a weather repeat adds nothing. What the attacker
           * earns its own move rank points from; the host earns nobody's.
           * Absent when no move did (a miss, the regular attack), and from a
           * host built before it, under which a teammate earns no points.
           */
          foeHurtBy?: string[];
      }
    /** The host would not resolve that strike; the attacker's gate opens now. */
    | { kind: 'strikeRefused'; peerId: string; seq: number; reason: StrikeRefusal }
    /**
     * The host resolved a peer's `useItem`: what it hit, what it did to the
     * user, and the log. Spends the user's action like `peerWaited`, which it
     * replaces for an item use.
     */
    | {
          kind: 'itemUsed';
          peerId: string;
          seq: number;
          itemKey: string;
          /** What the observer should animate: use, eat, give, or throw. */
          action?: PeerItemAction;
          /** The actor's facing when the item action was committed. */
          direction?: string;
          /** Actor tile at action resolution; legacy events omit it. */
          at?: GridPos;
          /** Throw path, when this item action has a projectile flight. */
          flight?: PeerItemFlight;
          /** Movement caused by the item, e.g. a warp or knockback. */
          displacement?: PeerDisplacement;
          /** Item particles replayed at the same geometry on every client. */
          vfx?: PeerVfxHit[];
          spd?: number;
          hits?: ReplicatedHit[];
          self?: PeerSelfEffect;
          log: LogLine[];
          hitDelayMs?: number;
          animMs?: number;
          impactMs?: number;
          /** The decoys standing once this item resolved (`DecoyState`). */
          decoys?: DecoyState[];
      }
    /** A peer's level-up / mega / eating / giving cue, fanned out. */
    | {
          kind: 'peerCue';
          peerId: string;
          cue: PeerCue;
          level?: number;
          forme?: string;
          itemKey?: string;
          targetPeerId?: string;
      }
    /**
     * `round` is the host's round at the hash (2026-12-02), so a guest whose
     * hash disagrees can say how far apart the two floors are; older hosts
     * leave it out and older guests ignore it.
     */
    | { kind: 'stateHash'; hash: number; round?: number };

/** The skies a floor can hold (the store's `WeatherType`); clear is `null`. */
export const FLOOR_WEATHERS: readonly DungeonWeather[] = ['sunny', 'rain', 'sandstorm', 'hail', 'snow', 'cloudy', 'fog'];

/**
 * A floor's weather as its host set it (`weatherSet`). `type` null is a clear
 * sky. `turns` is what the sky had left at `round` (the shared round when the
 * host set it), so a client taking it later counts down the rounds since.
 */
export interface SharedFloorWeather {
    type: DungeonWeather | null;
    turns: number;
    round: number;
}

export interface FloorEvent {
    seq: number;
    floor: number;
    body: FloorEventBody;
}

/**
 * Beside an intent, a floor event and a snapshot since 2026-12-29: the part
 * of the floor number it was sent from (0 the floor, else a detour room,
 * `PartyExit.from`'s numbers). Absent from an older build, which also
 * ignores it.
 */
export interface FloorPlaceField {
    place?: number;
}

/** Targeted history request; requestId survives floor changes on the requester. */
export interface FloorHistoryRequest {
    floor: number;
    requestId: number;
    afterSeq: number;
}

export interface FloorHistoryPage extends FloorHistoryRequest {
    /** Latest journalled sequence when the host answered. */
    throughSeq: number;
    /** Null means the host cannot supply a contiguous suffix from afterSeq. */
    events: FloorEvent[] | null;
}

/**
 * One decoy standing on the floor host's board (Substitute / Decoy Maker,
 * doc 30 §1.1; doc 55 §4.12). Decoys are host-authoritative on a host-combat
 * floor: the host's engine is the one that stands them up (its own strikes,
 * every teammate's, and the enemies'), soaks hits on them and knocks them
 * down. So the host sends the WHOLE list of decoys still standing on the
 * events that can change it — `strikeResolved`, `itemUsed`, `enemyActed` —
 * and on `roundAdvanced` as the back-stop, and every other client makes its
 * own board match the list: a decoy it lacks is stood up with the same id
 * on the same tile, one the list no longer names has fallen.
 *
 * Optional on all four, so an older client drops it like any field it does
 * not know and keeps its seq; the host sends it only while a decoy stands,
 * and once more, empty, when the last one falls.
 */
export interface DecoyState {
    /** The host's entity id (`decoy-<owner>-<turn>`), the same on every board. */
    id: string;
    at: GridPos;
    /** The caster's side: true for the party's decoys, false for a foe's. */
    ally: boolean;
    hp: number;
    level: number;
}

/** The floor events that carry the host's decoy list (`DecoyState`). */
export const DECOY_CARRIER_KINDS = ['roundAdvanced', 'strikeResolved', 'itemUsed', 'enemyActed'] as const;

/**
 * One host-resolved hit of an enemy attack. At most one of targetPeerId /
 * targetEnemyId / targetEscortId is set. Numbers are final (post-tuning); status/boosts are
 * the effects the host actually applied, so every client lands identically.
 */
export interface ReplicatedHit {
    /** Player-side target — the peer who OWNS the hit entity. */
    targetPeerId?: string;
    /** Enemy-side target (confusion friendly-fire, etc.). */
    targetEnemyId?: string;
    /** Shared mission escort target, whose live HP is host-authoritative. */
    targetEscortId?: string;
    /** Accuracy roll failed — render the miss, apply nothing. */
    miss?: boolean;
    damage: number;
    crit?: boolean;
    /** Type effectiveness multiplier (message/sfx flavor). */
    eff?: number;
    /** Host-applied status conditions (StatusType names). */
    status?: string[];
    /** Host-applied PMD stat-stage deltas (post-clamp), by stage key. */
    boosts?: Record<string, number>;
    /**
     * Statuses this hit took OFF the target (StatusType names): a thrown cure
     * (a Lum Berry at an enemy), or one a new status superseded. Removed
     * before `status` is applied. An older client ignores it.
     */
    cured?: string[];
    /**
     * The target's level once this hit landed, when the hit changed it (a
     * thrown Doom Seed). Enemy damage and the defeat award read the level,
     * so every copy takes it. An older client ignores it.
     */
    levelAfter?: number;
    /** HP restored on the target (Absorb-style or self-heal moves). */
    heal?: number;
    /**
     * The target's HP once this hit landed (doc 55 §4.2), for a host-resolved
     * strike or item. The reducer writes it into `enemies` / `escorts`, so the
     * state hash keeps covering enemy HP without a separate `enemyHpSet`.
     */
    hpAfter?: number;
    /** This hit knocked the target out. The ordered `enemyDefeated` still follows. */
    fainted?: boolean;
    /** Projectile geometry for an item or move hit, when it has a flight. */
    flight?: PeerItemFlight;
    /** Host-resolved movement caused by this hit. */
    displacement?: PeerDisplacement;
    /**
     * Which of the event's `log` lines are this hit's (doc 55 §4.2): the
     * EXCLUSIVE end index of the lines up to and including this hit, so its
     * own lines are `log.slice(previous hit's logTo ?? 0, logTo)`. Counted
     * across every hit of the event in wire order (a `strikeResolved` reads
     * its strikes one after another), never decreasing, never above
     * `log.length`. Only on an event that carries a `log` (`strikeResolved`,
     * `itemUsed`); absent means the log prints as one block, which is what
     * an older client does with it anyway.
     */
    logTo?: number;
    /**
     * This hit HELPED the actor's side (owner 2026-12-06, the supporters'
     * EXP share): it lowered an enemy's stats or gave it an affliction, or
     * it healed, cured or buffed a player. Set by the resolver
     * (`markSupport`, which knows which statuses are afflictions), read by
     * the reducer on a `strikeResolved` / `itemUsed`: the actor joins that
     * enemy's EXP roster, or the roster of every enemy the helped player is
     * fighting, at any range. Only on an event that carries a `log`, like
     * `logTo`; an older client ignores it.
     */
    support?: true;
    /**
     * The forme the TARGET's own ability left it in on this hit (#6486,
     * part 19): Disguise's 'Mimikyu-Busted' or Ice Face's 'Eiscue-Noice'
     * (the hit landed on its shield, which is spent), or Gulp Missile's
     * 'Cramorant' (it spat its catch). Every copy writes it into the body's
     * state (`applyAbilityFormeAfter`) and the body's owner takes the
     * forme. Only a forme the battle-formes table names survives the parse.
     * An older client ignores it.
     */
    formeAfter?: string;
    /**
     * The target's own bag item sends it away (doc 88 §8 EX-6c, the lake
     * trio's Robes): the host rolled it, and the target's owner picks the
     * tile on its own board, as `PeerSelfEffect.warp` has the attacker do.
     * Only on a hit on a teammate. A Teleport that Lunar Veil shares (EX-6h)
     * sets it too. An older client ignores it and stays.
     */
    warp?: boolean;
    /**
     * The type the target's own bag item turned it into on this hit (doc 88
     * §8 EX-6g, AI Brooch). Every copy of the body takes it
     * (`takeTypeShift`), and its owner then says so in presence (`ty`). Only
     * on a hit on a player, and only one of the 18 types survives the parse.
     * An older client ignores it and keeps its own types.
     */
    typeShift?: ExclusiveType;
    /**
     * The target's stocks after a teammate's Stockpile that Lunar Veil shares
     * (doc 88 §8 EX-6h), as `PeerSelfEffect.stockpile` has the attacker's.
     * Only on a hit on a player. An older client ignores it: the Defense and
     * Sp. Def rises still land there, the stock does not.
     */
    stockpile?: number;
    /**
     * The target bears a Grudge for the floor, from a teammate's Grudge that
     * Lunar Veil shares, as `PeerSelfEffect.grudge`. Only on a hit on a
     * player. An older client ignores it.
     */
    grudge?: boolean;
}

/**
 * What one move did to another player's Pokémon, for its owner to apply:
 * the effects of a `ReplicatedHit`, on the two messages that carry one hit
 * by itself (`attackHitPeer`, `peerAttackApplied`). Every optional field is
 * one an older client's parse drops.
 */
export type PeerHit = Pick<
    ReplicatedHit,
    'damage' | 'status' | 'crit' | 'eff' | 'boosts' | 'cured' | 'heal' | 'formeAfter' | 'warp' | 'typeShift' |
    'stockpile' | 'grudge'
>;

/** `hit`'s effects alone, each absent field left out. */
export function peerHitOf(hit: PeerHit): PeerHit {
    const { damage, status, crit, eff, boosts, cured, heal, formeAfter, warp, typeShift, stockpile, grudge } = hit;
    return {
        damage,
        ...(status !== undefined ? { status } : {}),
        ...(crit !== undefined ? { crit } : {}),
        ...(eff !== undefined ? { eff } : {}),
        ...(boosts !== undefined ? { boosts } : {}),
        ...(cured !== undefined ? { cured } : {}),
        ...(heal !== undefined ? { heal } : {}),
        ...(formeAfter !== undefined ? { formeAfter } : {}),
        ...(warp !== undefined ? { warp } : {}),
        ...(typeShift !== undefined ? { typeShift } : {}),
        ...(stockpile !== undefined ? { stockpile } : {}),
        ...(grudge !== undefined ? { grudge } : {}),
    };
}

/** Presence-sweep cadence: host checks for departed/hub peers this often. */
export const FLOOR_SWEEP_INTERVAL_MS = 3_000;
/** Sweep strikes before a hub-located peer is removed from the round roster. */
export const SWEEP_STRIKES_HUB = 4;
/** Sweep strikes before a fully disconnected peer is removed (faster). */
export const SWEEP_STRIKES_GONE = 2;
/**
 * Sweep strikes for a peer whose presence names a DIFFERENT floor. That's
 * positive evidence they're not in this fight (unlike 'in-hub', which a
 * floor transition can report transiently), so it needs only a confirmation
 * tick rather than the full hub grace window.
 */
export const SWEEP_STRIKES_OTHER_FLOOR = 2;
/** One floor-intent retry cadence and bound (doc 39). */
export const INTENT_RESEND_INTERVAL_MS = 2_000;
export const INTENT_RESEND_MAX_TRIES = 10;
/**
 * The most free steps one collapsed `move` may carry in `via` (doc 39
 * §2.5.1). Past it the outbox starts a new run rather than truncating a
 * path, because a dropped tile is a tile trigger nobody else fires.
 */
export const MOVE_VIA_MAX = 8;

/**
 * Sweep strikes before a missing SPARRING seat forfeits (doc 25 §6). Same
 * evidence the co-op sweep uses to drop a peer from the round roster — a
 * spar just has somewhere for that peer to go: walking out mid-fight is a
 * forfeit, so the remaining side gets a decided result instead of a floor
 * that quietly stops being a match.
 */
export const SPAR_SWEEP_STRIKES_FORFEIT = SWEEP_STRIKES_GONE;

/** Party-only zone identity; never sent to a Zosma public room. */
export interface ZonePresenceFields {
    zoneId?: string;
}
