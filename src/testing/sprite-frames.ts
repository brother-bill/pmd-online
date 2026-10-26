/**
 * The roster's real sprite frame sizes, as a spec can ask about them.
 *
 * The data is `fixtures/sprite-frame-sizes.json`, frozen off the CDN by
 * `pnpm run emit:sprite-frames`. What lives here is the shape and the two
 * questions the reach and body specs ask of it: who is the BIGGEST thing that
 * can walk up to a station, and who is the smallest. Both matter, and for the
 * same reason — the bug that prompted this (`walker-body.ts`) displaced the
 * walker's collider by `frameSize/2 - 8`, which is zero on the 32px frame
 * everything was calibrated against and 28px on Articuno.
 */

import { walkerBodyBox } from '../app/shared/class/walker-body';
import type { WalkerBodyBox } from '../app/shared/class/walker-body';

/**
 * A frame, `[width, height]` in px.
 *
 * Not a tuple type: this is read straight out of an imported JSON fixture,
 * and TypeScript types those arrays `number[]`. Saying `[number, number]`
 * here would only move the cast somewhere it reads like a promise.
 */
export type FrameSize = number[];

/** One species' frame sizes, on its default variant. */
export interface SpriteFrames {
    /** The Walk frame — what a walker shows on its way to a station. */
    walk: FrameSize;
    idle: FrameSize;
    /** The sleep pose (Sleep, else EventSleep, else Laying, else Idle). */
    sleep: FrameSize;
    /** The largest frame any of its animations uses (an attack, usually). */
    max: FrameSize;
}

export interface SpriteFrameSizes {
    source: string;
    sprites: Record<string, SpriteFrames>;
    /** Roster ids the CDN ships no sprite for — see the emitter. */
    missing: string[];
}

/** Every measured species, as `[id, frames]`, in id order. */
export function frameRows(sizes: SpriteFrameSizes): [string, SpriteFrames][] {
    return Object.entries(sizes.sprites);
}

function pick(
    sizes: SpriteFrameSizes,
    better: (candidate: SpriteFrames, best: SpriteFrames) => boolean,
): { id: string; walk: FrameSize; max: FrameSize } {
    const rows = frameRows(sizes);
    if (!rows.length) throw new Error('sprite-frame-sizes.json measured nothing');
    let best = rows[0];
    for (const row of rows) if (better(row[1], best[1])) best = row;
    return { id: best[0], walk: best[1].walk, max: best[1].max };
}

/** Area, so "biggest" means the same thing for a tall frame and a wide one. */
const area = (frame: FrameSize): number => frame[0] * frame[1];

/** The largest Walk frame in the roster — the worst case for a walk-up. */
export function largestWalkFrame(sizes: SpriteFrameSizes) {
    return pick(sizes, (candidate, best) => area(candidate.walk) > area(best.walk));
}

/** The smallest Walk frame — the other end, so a run proves the RANGE. */
export function smallestWalkFrame(sizes: SpriteFrameSizes) {
    return pick(sizes, (candidate, best) => area(candidate.walk) < area(best.walk));
}

/** The largest frame of any animation — what a flourish can put on screen. */
export function largestAnyFrame(sizes: SpriteFrameSizes) {
    return pick(sizes, (candidate, best) => area(candidate.max) > area(best.max));
}

/** A frame size to run a reach flood for, with the body it produces. */
export interface RosterBody {
    /** Why this frame is in the run — printed in the failure message. */
    label: string;
    id: string;
    frame: FrameSize;
    box: WalkerBodyBox;
}

/**
 * The frames every map's reach spec is run against.
 *
 * Three, and each is a different way the shipped bug bit: the biggest walker
 * in the roster (the Articuno case — a displaced body cannot reach the
 * counter), the smallest (the other end of the range, so a body that scaled
 * with the frame would fail HERE instead), and the widest frame ANY animation
 * puts on screen, because the hub's move flourish (`playMoveAnim`) plays one
 * while the player is standing at a station.
 */
export function rosterBodies(sizes: SpriteFrameSizes): RosterBody[] {
    const largest = largestWalkFrame(sizes);
    const smallest = smallestWalkFrame(sizes);
    const flourish = largestAnyFrame(sizes);
    return [
        { label: 'largest Walk frame', id: largest.id, frame: largest.walk, box: boxOf(largest.walk) },
        { label: 'smallest Walk frame', id: smallest.id, frame: smallest.walk, box: boxOf(smallest.walk) },
        { label: 'widest frame of any animation', id: flourish.id, frame: flourish.max, box: boxOf(flourish.max) },
    ];
}

function boxOf(frame: FrameSize): WalkerBodyBox {
    return walkerBodyBox(frame[0], frame[1]);
}
