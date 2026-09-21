/**
 * Where a staircase that is not the floor's exit leads (doc 30 §1.3).
 *
 * There are three of these one-floor detours now and they share every piece
 * of machinery — the pending latch, the party's stair vote, the hand-built
 * floor that replaces PIGO output, the exit that steps onto the floor the
 * run was always going to reach next:
 *
 *  - `room`    the hidden staircase's treasure room (G2);
 *  - `bazaar`  the hidden staircase's Secret Bazaar (doc 30 §1.3.2);
 *  - `chamber` the sealed staircase's locked chamber (doc 30 §1.3.3).
 *
 * What differs is one builder call and, for the chamber, a Key. So the KIND
 * is a value the scene latches rather than three booleans, and the two rolls
 * that produce it live here — both pure functions of the floor seed, never
 * of the client, because a party detours as one and two peers must not
 * disagree about which room they are standing in.
 *
 * Free of Phaser and of Angular: the specs import this directly.
 */
import { BALANCE } from '../../../config/balance.config';

export type DungeonDetour = 'room' | 'bazaar' | 'chamber';

/**
 * The wire code for a detour on the party's stair-vote message (doc 10 §3).
 *
 * `StairsVotePayload.secret` was a 0/1 flag when the treasure room was the
 * only destination. It is a CODE now rather than a second field because the
 * payload is `Record<string, number>` over the wire and the vote is the one
 * message that has to carry the destination: a peer who learns only "someone
 * took stairs that were not the exit" builds the wrong room.
 */
export const DETOUR_WIRE_CODE: Readonly<Record<DungeonDetour, number>> = {
    room: 1,
    bazaar: 2,
    chamber: 3,
};

/** The inverse, tolerant of an unknown code (treated as the plain stairs). */
export function detourFromWireCode(code: number): DungeonDetour | undefined {
    return (Object.keys(DETOUR_WIRE_CODE) as DungeonDetour[]).find(
        kind => DETOUR_WIRE_CODE[kind] === code,
    );
}

function hash32(n: number): number {
    let h = (n ^ 0x9e3779b9) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

/** A hash of (seed, salt) as a number in [0,1) — never the gameplay stream. */
function unitHash(seed: number, salt: number): number {
    return hash32(seed ^ salt) / 4294967296;
}

/**
 * Which of the two rooms THIS floor's hidden staircase opens onto.
 *
 * Its own hash of the floor seed rather than a gameplay draw, for the reason
 * `kecleon-shop.config.ts` gives: a client that rebuilds the floor (a leader
 * swap, a quicksave resume, a mid-floor join) has not drawn the same number
 * of gameplay rolls, and the destination must not depend on that.
 */
export function hiddenStairsDestination(floorSeed: number): DungeonDetour {
    return unitHash(floorSeed, 0x7bada2) < BALANCE.secretBazaarChance ? 'bazaar' : 'room';
}

/**
 * Does this floor carry a SEALED staircase (doc 30 §1.3.3)?
 *
 * Independent of the hidden-stairs roll: a floor may have both, and they are
 * different things — one is invisible and free, the other is in plain sight
 * and costs a Key. Same seeded-per-floor discipline for the same reason.
 */
export function floorHasSealedStairs(floorSeed: number): boolean {
    return unitHash(floorSeed, 0x5ea1ed) < BALANCE.sealedChamberChance;
}

/**
 * Which of `count` candidate tiles this floor's seal sits on.
 *
 * A hash and not a gameplay draw, for the third time and the same reason:
 * the scene places the seal while building the floor, and a client that
 * rebuilt the floor mid-run would otherwise lock a different staircase than
 * its party did.
 */
export function sealedStairsIndex(floorSeed: number, count: number): number {
    if (count <= 0) return 0;
    return hash32(floorSeed ^ 0x10cbed) % count;
}

/** The chamber's footprint, for `buildSecretRoom` (doc 30 §1.3.3). */
export function sealedChamberShape(): {
    width: number;
    height: number;
    items: number;
    salt: number;
} {
    return {
        width: BALANCE.sealedChamberWidth,
        height: BALANCE.sealedChamberHeight,
        items: BALANCE.sealedChamberItems,
        // Not the treasure room's 0x53c7e7 — see `SecretRoomShape`.
        salt: 0xc8a3be,
    };
}
