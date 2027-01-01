import type { EntityStats, EntityStatus } from './entity-types';
import { permanentTravelSpeed } from './iq-skills';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import {
    DEFAULT_PMD_STAT_STAGES,
    entryFormeSpecies,
    isBattleFormeOf,
    megaFormeByName,
} from '../../../../shared/lib/pokemon-data';
import type { FusionNote, MegaForme } from '../../../../shared/lib/pokemon-data';

/**
 * Mid-dungeon leader switch (doc 30 §1.5) — the ONE place the dungeon knows
 * how to hand the input over to another party member.
 *
 * The hub already does this for the square (`refreshLeaderSprite`: rebuild
 * the walking sprite, re-attach the collider, re-follow the camera). The
 * dungeon's version has more to move — the turn engine, the PP tracker, the
 * carried stats, the roster's own idea of who leads — so it is written as a
 * script over a host interface rather than as another method buried in the
 * 6k-line scene. The scene implements the eight steps; the ORDER and the
 * refusals live here, and are specced here.
 *
 * The invariants a switch must leave behind, and the step that owns each:
 *
 *  - **input target** — `rebuildLeader` builds a fresh `DungeonPlayer` for
 *    the promoted member; the keyboard/pad drive that object and nothing else.
 *  - **camera target** — the same step re-runs `startFollow` on the new
 *    sprite. The old sprite is destroyed, so a missed re-follow is a camera
 *    parked on a dead object, not a stale-but-working one.
 *  - **HUD** — `rebuildLeader` re-runs the turn system, whose first act is
 *    `syncEntities`; the status panel reads `playerEntity()` and therefore
 *    follows without knowing a switch happened.
 *  - **Z-target** — `resetTargeting` drops the rotation lock, which was an
 *    aim struck from the OLD leader's tile at a foe that may not even be in
 *    the new one's line of sight.
 */

/** A party member's live progress, carried across any rebuild of the floor. */
export interface PartyCarry {
    stats: EntityStats;
    moves: string[];
    /** Remaining PP in slot order (the tracker is rebuilt per floor). */
    pp?: number[];
    /**
     * The member's own move links (doc 30 §1.6), one flag per gap in
     * `moves`. Every member holds its own (owner, 2026-12-06), so a floor
     * rebuild must not un-chain any of them, and a leader switch trades
     * them with the rest of the carry: nobody's chain moves to anyone else.
     */
    moveLinks?: boolean[];
    /**
     * What an ally held as its floor ended. `stats` hold that item's bonus,
     * so the rebuilt body must hold the item, and the roster entry it is
     * rebuilt from does not always name it: a seeded run's team are copies
     * no find or give is written home for.
     */
    held?: HeldCarry;
    /**
     * The Mega forme `stats` were built in ('Mega-X'), absent for the base
     * forme. A Mega stays on its member for the whole expedition (owner,
     * 2026-12-20, replacing 2026-12-04's "only the leader is ever Mega"):
     * across the stairs, and through a leader switch either way, so the
     * old leader comes back as a Mega ally and a Mega ally leads as a Mega.
     * `carriedMega` is the one read of it; `stats` are already in it.
     */
    megaForme?: string;
    /**
     * The forme a move switched the member into this run ('Meloetta-
     * Pirouette', `DungeonEntity.formeSpecies`), absent for the base forme.
     * Unlike a Mega it is the member's own and goes where the member goes:
     * across the stairs, and to the old leader as an ally or the promoted
     * ally as the leader. `stats` are already in it.
     */
    formeSpecies?: string;
    /**
     * Where the member stood and what it was carrying into the next turn,
     * captured ONLY by a leader switch (player report 2026-12-03: a switch
     * wiped every stat stage, both raised and lowered, and put the partner
     * back beside the leader like a floor entry). A switch is the same floor
     * and the same moment, so nobody moves and nothing about the party
     * changes; a floor advance captures no `board`, and its carry still
     * resets the floor-scoped state (`statsAfterRebuild`).
     */
    board?: BoardCarry;
}

/** A held slot, as a carry keeps it. */
export interface HeldCarry {
    item: string | null;
    sticky: boolean;
}

/** Put a carried held slot back on the rebuilt body. No carry leaves the body as it is. */
export function putInHand(body: { heldItem?: string | null; heldItemSticky?: boolean }, held: HeldCarry | undefined): void {
    if (!held) return;
    body.heldItem = held.item;
    body.heldItemSticky = held.sticky;
}

/** One member's place and volatile battle state on the floor it is still on. */
export interface BoardCarry {
    position: GridPosition;
    direction: Direction8;
    /** Sleep, poison, confusion… with their turn counters and data. */
    statuses: EntityStatus[];
    /**
     * The held slot as it was on the board. The roster entry the rebuild
     * reads can lag it: an equip is written without being awaited, and a
     * seeded run's never. The carried stats already hold this item's bonus,
     * so the rebuilt body must hold this item.
     */
    held?: HeldCarry;
}

/** What a switch captures a member from: the live entity on the board. */
export interface BoardMember {
    position: GridPosition;
    direction: Direction8;
    statuses?: EntityStatus[];
    heldItem?: string | null;
    heldItemSticky?: boolean;
}

/** Snapshot a member's place and statuses (deep copies: the body is destroyed). */
export function captureBoard(member: BoardMember): BoardCarry {
    return {
        position: { x: member.position.x, y: member.position.y },
        direction: member.direction,
        statuses: structuredClone(member.statuses ?? []),
        held: { item: member.heldItem ?? null, sticky: member.heldItemSticky === true },
    };
}

/**
 * The forme a carried member is rebuilt in (`PartyCarry.formeSpecies`, a
 * move's forme such as Relic Song's Pirouette): the carried one while it is
 * one of the member's own species' formes and not its base, else undefined.
 * A carry for another species (a debug swap, an evolution) never puts a
 * body in a forme that is not its own.
 */
export function carriedForme(
    member: { species: string },
    carry: Pick<PartyCarry, 'formeSpecies'>,
): string | undefined {
    const forme = carry.formeSpecies;
    if (!forme || !isBattleFormeOf(member.species, forme)) return undefined;
    // Its base forme is no forme at all (`DungeonEntity.formeSpecies` absent).
    const id = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');
    return id(forme) === id(member.species) ? undefined : forme;
}

/**
 * The Mega forme a carried member is rebuilt in (`PartyCarry.megaForme`):
 * the carried one while it is still its own species' forme (matched the
 * dex's loose way, as the leader's `resolveLeaderMega` does), else
 * undefined, the base forme. Its carried stats are already in it, so a
 * body rebuilt from the carry keeps its Mega numbers, types and ability,
 * and is drawn in the Mega coat. A carry that names another species' forme
 * (a debug swap) never makes a body Mega.
 */
export function carriedMega(
    member: { species: string },
    carry: Pick<PartyCarry, 'megaForme'>,
): MegaForme | undefined {
    const forme = carry.megaForme;
    return forme ? megaFormeByName(member.species, forme) : undefined;
}

/**
 * The forme a member STARTS a run in: the one chosen for it in town (the
 * roster's `forme`, through `entryFormeSpecies`, so a Meloetta that forgot
 * Relic Song enters as Aria), or the one its held item gives it (a Dialga
 * with its Adamant Crystal, doc 109), or the one it is fused in (doc 113), or
 * undefined for its base forme. Read once,
 * when a run begins (the leader's `leaderForme`, an ally spawned with no
 * carry). From then on the run's own forme (a carry, `leaderForme`) wins.
 */
export function townEntryForme(member: {
    readonly species: string;
    readonly moves: readonly string[];
    readonly forme?: string;
    readonly heldItem?: string | null;
    readonly fusedWith?: FusionNote;
}): string | undefined {
    return carriedForme(member, { formeSpecies: entryFormeSpecies(member) });
}

/**
 * The stats a carried member is rebuilt with. With a `board` (a leader
 * switch: same floor) they are the live stats verbatim, stat stages, speed
 * changes, a charge and Counter's memory included. Without one (the stairs,
 * an evolution, a debug swap) the floor-scoped state resets, as it always
 * has: stages back to 0, speed back to its permanent level
 * (`permanentTravelSpeed`: normal, or Time Tripper's), no charge in flight.
 */
export function statsAfterRebuild(carry: PartyCarry): EntityStats {
    if (carry.board) return structuredClone(carry.stats);
    return {
        ...carry.stats,
        // A type AI Brooch gave it lasts the floor (doc 88 §8 EX-6g): its own again.
        types: [...(carry.stats.typeShift?.own ?? carry.stats.types)],
        typeShift: undefined,
        statStages: { ...DEFAULT_PMD_STAT_STAGES },
        // Speed effects (Agility, String Shot, All-Mach Orb) and
        // mid-charge state are floor-scoped — never carry them up. Time
        // Tripper is not: it is the body's own level on every floor.
        travelSpeed: permanentTravelSpeed(carry.stats),
        travelSpeedChanges: undefined,
        travelSpeedBase: undefined,
        charging: undefined,
        lastDamageTaken: undefined,
        // Rage Fist's hits are the floor's: a new floor, none taken.
        hitsTaken: undefined,
        // Last Resort's record is the floor's too: every move is unused again.
        movesUsed: undefined,
        // Emergency Exit's once-a-floor mark: a new floor, a new first hit.
        pinchWarped: undefined,
        // Ball Fetch's once-a-floor mark, the same.
        ballFetched: undefined,
        // Berry Booster's, the same: the stages it raised are back at 0.
        berryBoosted: undefined,
        // An ability Mummy, Trace and the rest gave it lasts the floor
        // (#6486, part 17): the next one starts with its own.
        abilityOverride: undefined,
        // Commander's once-a-floor mark, the same.
        commanded: undefined,
        // Disguise and Ice Face come back, a Gulp Missile catch is gone,
        // and Illusion's guise is put on again as the floor begins (#6486,
        // part 19).
        shieldBroken: undefined,
        gulpMissile: undefined,
        illusion: undefined,
    };
}

/** Why a requested switch was declined. Every one of these is player-visible. */
export type LeaderSwitchRefusal =
    /** No live run, or the leader is down (the run is ending, not swapping). */
    | 'no-run'
    /** Mid-turn. The swap is free, but it still happens between turns. */
    | 'not-your-turn'
    /** Not a party ally we can promote (a peer mirror, an escort, a typo). */
    | 'unknown-ally'
    /** Fainted allies sit out the rest of the run — they cannot take point. */
    | 'ally-down'
    /** EoS rule: never hand over the reins with something swinging at you. */
    | 'foe-adjacent'
    /** Boss cutscene, pit/dojo copies, or an MP session with peers. */
    | 'locked';

/** What the caller needs to know about one candidate, to decide. */
export interface SwitchCandidate {
    id: string;
    speciesName: string;
    /** The player's own name for it (`DungeonEntity.nickname`); the announcement reads `entityName`. */
    nickname?: string;
    /** Sprite id (4-digit dex) for the rebuilt leader. */
    pokemonId: string;
    tile: GridPosition;
    fainted: boolean;
}

export interface LeaderSwitchRequest {
    candidates: readonly SwitchCandidate[];
    allyId: string;
    /** `DungeonTurnStore.dungeonActive()`. */
    dungeonActive: boolean;
    /** `DungeonTurnStore.isPlayerTurn()`. */
    playerTurn: boolean;
    /**
     * `DungeonTurnStore.canSwitchLeader()` — the foe-adjacency half of the
     * EoS rule AND the scene's lock, already folded together.
     */
    canSwitchLeader: boolean;
    /** `DungeonTurnStore.leaderSwitchLocked()` — tells the two halves apart
     *  so the refusal message can say WHICH rule stopped it. */
    locked: boolean;
}

/**
 * The guard, as one pure function so the ground menu can grey the entry out
 * on exactly the rule the scene will refuse on.
 */
export function leaderSwitchRefusal(req: LeaderSwitchRequest): LeaderSwitchRefusal | null {
    if (!req.dungeonActive) return 'no-run';
    if (req.locked) return 'locked';
    const candidate = req.candidates.find(c => c.id === req.allyId);
    if (!candidate) return 'unknown-ally';
    if (candidate.fainted) return 'ally-down';
    if (!req.playerTurn) return 'not-your-turn';
    if (!req.canSwitchLeader) return 'foe-adjacent';
    return null;
}

/** i18n key for a refusal (`story.party.switch.refuse.*`). */
export function leaderSwitchRefusalKey(refusal: LeaderSwitchRefusal): string {
    return `story.party.switch.refuse.${refusal}`;
}

/**
 * Re-key the captured party carry around a promotion.
 *
 * The floor-rebuild machinery keys progress by ROLE, not by name: one
 * `carryOver` for whoever the input drives and an `allyCarry` map for
 * everyone else. A promotion therefore has to trade those two entries over
 * before the rebuild runs, or the new leader wakes up with the old leader's
 * HP and the old leader is respawned at full.
 *
 * Mutates `allyCarry` in place (the scene owns that map) and returns the
 * carry the promoted member should lead with, or null when it has none —
 * a fainted ally, which `leaderSwitchRefusal` has already declined.
 */
export function repointPartyCarry(
    leaderCarry: PartyCarry | undefined,
    allyCarry: Map<string, PartyCarry>,
    promotedAllyId: string,
    oldLeaderRosterId: string | undefined,
): PartyCarry | null {
    const promoted = allyCarry.get(promotedAllyId);
    if (!promoted) return null;
    allyCarry.delete(promotedAllyId);
    // A leader with no carry can't happen on a live floor (captureParty runs
    // first), but an old leader whose roster id we can't name would silently
    // drop its progress — so this is a guard, not a convenience.
    if (leaderCarry && oldLeaderRosterId) {
        allyCarry.set(oldLeaderRosterId, leaderCarry);
    }
    return promoted;
}

/**
 * Everything the switch script needs from the dungeon scene. Kept narrow on
 * purpose: each method is one of the eight steps, so the spec asserts the
 * script, not the scene.
 */
export interface LeaderSwitchHost {
    /** The candidates + store flags for `leaderSwitchRefusal`. */
    request(allyId: string): LeaderSwitchRequest;
    /**
     * The old leader leaves the fight: Regenerator heals it here
     * (`TurnEngine.regenerateOnLeaving('leader')`), before `captureParty`
     * snapshots the HP it takes back into the line as an ally.
     */
    leaderStepsDown(): void;
    /** Snapshot every living party member's stats/moves/PP. */
    captureParty(): void;
    /**
     * Trade the captured leader/ally carry entries (`repointPartyCarry`).
     * False when there was nothing to promote — abort rather than rebuild.
     */
    repointCarry(allyId: string): boolean;
    /** Promote in the roster, so run-end persistence writes the right entry. */
    promoteInRoster(allyId: string): Promise<void>;
    /** Rebuild the input-driven sprite at `at`: camera + HUD follow it. */
    rebuildLeader(pokemonId: string, at: GridPosition): Promise<void>;
    /** Drop the rotation lock — it was the old leader's aim. */
    resetTargeting(): void;
    /** Combat-log line, already resolved to the player's language. */
    announce(candidate: SwitchCandidate): void;
}

/**
 * Hand the input to `allyId`. Returns the refusal, or null on success.
 *
 * Order matters and is the reason this is a script:
 *   1. refuse early — nothing below is undoable cheaply;
 *   2. let the old leader step down (Regenerator heals it), so the capture
 *      below holds the HP it goes back into the line with;
 *   3. capture the party BEFORE the roster moves, so the snapshot is of the
 *      board as the player last saw it;
 *   4. repoint the carry while we still know who the old leader was;
 *   5. promote in the roster;
 *   6. rebuild (input + camera + HUD in one step, by construction);
 *   7. drop the old leader's targeting;
 *   8. say so.
 */
export async function switchDungeonLeader(
    host: LeaderSwitchHost,
    allyId: string,
): Promise<LeaderSwitchRefusal | null> {
    const request = host.request(allyId);
    const refusal = leaderSwitchRefusal(request);
    if (refusal) return refusal;

    const candidate = request.candidates.find(c => c.id === allyId)!;

    host.leaderStepsDown();
    host.captureParty();
    if (!host.repointCarry(allyId)) return 'ally-down';
    await host.promoteInRoster(allyId);
    await host.rebuildLeader(candidate.pokemonId, candidate.tile);
    host.resetTargeting();
    host.announce(candidate);
    return null;
}
