import { FISHING_3D as F } from '../config/fishing-3d.config';
import type { AnglerPhase } from '../lib/pier/lake-phase';
import { PIER_PLACES, pierSpot, type PierPlace } from '../lib/pier/pier-places';
import { lakeArmsLayout, lakeArmsRect, lakeFootprint, landHeight } from './lake-layout';
import { TACKLE_AT_REST, arcPoint, reelInProgress, tackleAt, tackleOnPhase, type LakePhase, type TackleState, type Vec3 } from './lake-reel';
import { shoreZ } from './lakeside-shaders';

/**
 * Another angler's line on the shared pier (doc 108 §4), as plain numbers:
 * where they stand, where they cast to, and where their bobber is for the
 * phase presence gives and this screen's own clock. No three.js, so the
 * specs read every phase without a renderer; `LakesideAnglers` draws it.
 *
 * It is what `LakesideTackle` does for your own line, less what is only
 * yours: no fish under the bobber and no nibbles, since nobody is shown
 * what is on another player's hook.
 */

const R = F.reel;
const P = F.pier;

/** Where the feet of the angler at `place` stand. */
export function pierFeet(place: PierPlace): Readonly<Vec3> {
    const spot = pierSpot(place);
    if (spot.on === 'arm') return { x: spot.x, y: F.leaderAnchor[1], z: spot.z };
    const z = shoreZ(spot.x) + spot.inland;
    return { x: spot.x, y: landHeight(spot.x, z), z };
}

/** The golden ratio's fraction: places next to each other land far apart in 0..1. */
const spread = (index: number): number => (index * 0.618034) % 1;

/** What floats round the arms, where a bobber would sit on it. */
const AFLOAT = lakeArmsLayout()
    .filter(piece => piece.slot !== 'lake_jetty')
    .map(piece => lakeFootprint(piece.slot, piece.x, piece.y, piece.z, piece.modelScale));

const REST = PIER_PLACES.map(castTo);

/** Where the bobber of the angler at `place` floats, world x and z: the same on every cast, and nobody else's. */
export function pierBobberRest(place: PierPlace): readonly [number, number] {
    return REST[place.index];
}

function castTo(place: PierPlace): readonly [number, number] {
    const feet = pierFeet(place);
    const [near, far] = P.castOut[place.on];
    const out = near + (far - near) * spread(place.index);
    const x = feet.x + R.rodVector[0];
    if (place.on === 'arm') return [x, feet.z - out];
    // The shore behind the arms has only the strip of water between the two.
    const [x0, , x1, z1] = lakeArmsRect();
    const behindArm = x > x0 - P.castOut.clearOfDeck && x < x1 + P.castOut.clearOfDeck;
    const z = Math.max(shoreZ(x) - out, behindArm ? z1 + P.castOut.clearOfDeck : -Infinity);
    return [clearOfPads(x, z), z];
}

/** `x`, or the nearest step along the shore where no lily pad or post floats at `z`. */
function clearOfPads(x: number, z: number): number {
    for (let step = 0; step < 12; step++) {
        const at = x + (step % 2 ? 1 : -1) * Math.ceil(step / 2) * 0.2;
        if (AFLOAT.every(piece => Math.hypot(piece.x - at, piece.z - z) > piece.r + 0.15)) return at;
    }
    return x;
}

/** One angler's line as this screen follows it. */
export interface AnglerLine {
    readonly phase: AnglerPhase;
    /** When the phase began here; -Infinity for one already on when they were first seen. */
    readonly sinceMs: number;
    readonly tackle: TackleState;
}

/** The lake's own word for each phase: what the tackle's rules are written in. */
const LAKE_PHASE: Readonly<Record<AnglerPhase, LakePhase>> = {
    // At rest the line comes in as after a miss, wherever a phase between was not heard.
    rest: 'missed',
    'line-out': 'wait',
    bite: 'bite',
    reeling: 'reel',
    landed: 'landed',
    missed: 'missed',
};

const isOut = (phase: AnglerPhase): boolean => phase === 'line-out' || phase === 'bite' || phase === 'reeling';

/** An angler seen for the first time: their line where the phase has it. Nothing that happened before is played. */
export function anglerFirstSeen(phase: AnglerPhase): AnglerLine {
    return { phase, sinceMs: -Infinity, tackle: isOut(phase) ? { pose: 'out', sinceMs: -Infinity } : TACKLE_AT_REST };
}

/** The phase moved (an edge). The same line when it did not. */
export function anglerOnPhase(line: AnglerLine, phase: AnglerPhase, nowMs: number, reducedMotion: boolean): AnglerLine {
    if (phase === line.phase) return line;
    return { phase, sinceMs: nowMs, tackle: tackleOnPhase(line.tackle, LAKE_PHASE[phase], nowMs, reducedMotion) };
}

/** The line at `nowMs`: one that has finished coming in hangs from the rod. */
export function anglerLineAt(line: AnglerLine, nowMs: number, reducedMotion: boolean): AnglerLine {
    const tackle = tackleAt(line.tackle, nowMs, reducedMotion);
    return tackle === line.tackle ? line : { ...line, tackle };
}

/** Is the bobber still in the air on its way out? Never under reduced motion. */
export function anglerCasting(line: AnglerLine, nowMs: number, reducedMotion: boolean): boolean {
    return line.phase === 'line-out' && !reducedMotion && nowMs - line.sinceMs < R.castMs;
}

/** Your own cast's reach over the water: a shorter line arcs and sags by its share of it. */
const OWN_REACH = F.leaderAnchor[2] - R.bobberRest[1];

const reachShare = (tip: Vec3, rest: readonly [number, number]): number =>
    Math.min(1, Math.hypot(rest[0] - tip.x, rest[1] - tip.z) / OWN_REACH);

/** Where the bobber is: under the rod's `tip`, at `rest` on the water (`surface` its height there), or between them. */
export function anglerBobber(line: AnglerLine, tip: Vec3, rest: readonly [number, number], surface: number, nowMs: number, reducedMotion: boolean): Vec3 {
    const hanging = { x: tip.x, y: tip.y - R.bobberHang, z: tip.z };
    const floating = { x: rest[0], y: surface, z: rest[1] };
    if (line.tackle.pose === 'stowed') return hanging;
    if (line.tackle.pose === 'reeling') {
        const k = 1 - (1 - reelInProgress(line.tackle, nowMs)) ** 3;
        return arcPoint(floating, hanging, k, R.reelArcHeight * reachShare(tip, rest));
    }
    if (anglerCasting(line, nowMs, reducedMotion)) {
        return arcPoint(tip, floating, (nowMs - line.sinceMs) / R.castMs, R.castArcHeight * reachShare(tip, rest));
    }
    return line.phase === 'bite' || line.phase === 'reeling' ? { ...floating, y: surface - R.biteDepth } : floating;
}

/** How far the line hangs at its middle: slack on the water, tight on the reel, and taken up as it comes in. */
export function anglerSag(line: AnglerLine, tip: Vec3, rest: readonly [number, number], nowMs: number): number {
    if (line.tackle.pose === 'stowed' || line.phase === 'reeling') return 0;
    const share = reachShare(tip, rest);
    if (line.tackle.pose === 'reeling') {
        return (line.phase === 'missed' ? R.slackSag : 0) * share * (1 - reelInProgress(line.tackle, nowMs));
    }
    return R.lineSag * share;
}
