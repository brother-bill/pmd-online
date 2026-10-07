/**
 * The club floor's geometry and its light rig — the arithmetic behind
 * `club.scene.ts`, kept free of Phaser so it can be tested (doc 26 §10.4).
 *
 * Nothing here draws. The scene asks "where does this cone point this
 * millisecond" and "where does dancer 5 stand", and everything that can be
 * wrong about a spotlight that never comes back, or a crowd that lands on top
 * of the star, is wrong HERE, where a spec can see it.
 */
import type { ClubFloorDef, SpotlightDef } from '../../../shared/config/rhythm.config';
import { CLUB_PULSE, DEFAULT_CHART_ID } from '../../../shared/config/rhythm.config';
import { Scenes } from '../../../shared/enums/scenes';
import { selectAccessories } from '../../../shared/config/accessories.config';
import {
    SHADOW_DEPTH_GAP,
    WALKER_FEET_DY,
    districtActorDepth,
} from '../district/district-plumbing';

/**
 * Where this visit hands the player back to, and what it offers — resolved
 * from THIS entry's payload every time, never from the last one's.
 *
 * The scene instance outlives a visit (`remove: false`), so a field that is
 * only written "when given" keeps whatever the previous entry wrote: a
 * `from`-less entry after a Guild Grounds visit would still leave for the
 * Guild Grounds, and one after a hub visit for the hub, depending on nothing
 * this entry said. So both fall back explicitly, and `missingFrom` is there
 * for the scene to say out loud (in dev) that an entry forgot its return
 * address — the hub fallback is a safe landing, not a correct one.
 */
export function resolveClubVisit(payload: { from?: string; chartId?: string } = {}): {
    returnTo: string;
    chartId: string;
    missingFrom: boolean;
} {
    return {
        returnTo: payload.from || Scenes.HubWorld,
        chartId: payload.chartId || DEFAULT_CHART_ID,
        missingFrom: !payload.from,
    };
}

/**
 * What talking to the star does (doc 26 §10.6). Alone on the floor she starts
 * the song at once, exactly as before there were lobbies — that run is still
 * advertised, so whoever walks in can join it late. With somebody else here
 * she offers her choices instead (`RhythmService.choose`): a lobby, the song
 * already playing, or a dance alone.
 */
export function starEntry(peersOnFloor: number): 'start' | 'choose' {
    return peersOnFloor > 0 ? 'choose' : 'start';
}

/**
 * The star nameplate's second line: a lobby somebody ELSE is advertising, and
 * how full it is — or null for no line. Decorative: the overlay's floor notice
 * is the accessible version of the same news.
 */
export function starLobbyLine(
    room: { phase: 'lobby' | 'playing'; hostId: string; hostName: string | null; members: number; capacity: number } | null,
    selfId: string,
): { name: string | null; count: number; capacity: number } | null {
    if (!room || room.phase !== 'lobby' || room.hostId === selfId) return null;
    return { name: room.hostName?.trim() || null, count: room.members, capacity: room.capacity };
}

/**
 * What the club puts ON THE WIRE about what you are wearing (owner 2026-09-22:
 * "Wardrobe items aren't reflected in the Stadium dance floor. Is it
 * replicated to other players for them to see too?").
 *
 * The club's half of the answer was missing, and missing in a way that mostly
 * worked: presence is a MERGE, so a dancer's hat survived only because the
 * Guild Grounds had written the field on its way out (`DistrictScene`'s
 * `applyLeaderAppearance`). Reload and rejoin from inside the room, join a
 * party from inside it, or change leader or wardrobe while it is live, and the
 * field was never written by anybody — the local avatar changed hat and every
 * other client went on drawing the old one, or none.
 *
 * The same normalisation the wire applies on arrival (`parseAccessoryIds`),
 * applied before it leaves: a room that broadcasts an id the catalogue does
 * not have, or two hats, is a room whose peers all render something else. An
 * empty list is the meaningful "nothing, deliberately" — see the no-leader
 * branch in `ClubScene.bindWardrobe`.
 */
export function wardrobePresence(ids: readonly string[]): { accessories: string } {
    return { accessories: selectAccessories(ids).map(def => def.id).join(',') };
}

/**
 * Where a spotlight points, in degrees from straight down.
 *
 * A triangle wave, not a sine: a rig sweeping at constant angular speed with
 * a hard turn at each end is what a real moving head does, and the constant
 * speed is what lets a player feel the room's tempo without the light ever
 * being the thing they have to watch.
 *
 * Under the reduced-motion opt-out the cone PARKS at `fromDeg` rather than
 * disappearing: the room stays lit, it just stops moving. Turning the lights
 * off instead would make the reduced-motion club a different, darker place.
 */
export function spotlightAngleDeg(
    def: SpotlightDef,
    elapsedMs: number,
    reducedMotion: boolean,
): number {
    if (reducedMotion) return def.fromDeg;
    const period = Math.max(1, def.periodMs);
    // 0..1 across a full there-and-back.
    const cycle = ((elapsedMs % period) + period) % period / period;
    const wave = cycle < 0.5 ? cycle * 2 : 2 - cycle * 2;
    return def.fromDeg + (def.toDeg - def.fromDeg) * wave;
}

/** Where a dancer stands. Scene pixels. */
export interface DancerSpot {
    x: number;
    y: number;
    /** Phase offset for this dancer's animation, ms — so the floor is not in lockstep. */
    phaseMs: number;
}

/**
 * Lay `count` dancers out across the floor.
 *
 * Deterministic, and deliberately not random: a seeded draw would be one more
 * thing to keep in step for multiplayer, and the floor reads better arranged
 * than scattered. Two staggered rows, the back row inset by half a step, so
 * nobody stands directly behind anybody.
 *
 * `avoidCentre` is the star's half-width: the middle of the front row is left
 * empty so the crowd never stands in front of the Pokémon you came to talk to.
 */
export function dancerSpots(
    count: number,
    bounds: { left: number; right: number; frontY: number; backY: number },
    avoidCentre = 0,
): DancerSpot[] {
    const spots: DancerSpot[] = [];
    if (count <= 0) return spots;
    const rows = 2;
    const perRow = Math.ceil(count / rows);
    const centre = (bounds.left + bounds.right) / 2;

    for (let i = 0; i < count; i++) {
        const row = i < perRow ? 0 : 1;
        const indexInRow = row === 0 ? i : i - perRow;
        const countInRow = row === 0 ? perRow : count - perRow;
        const step = (bounds.right - bounds.left) / (countInRow + 1);
        let x = bounds.left + step * (indexInRow + 1);
        if (row === 1) x += step / 2;
        // Push out of the star's lane rather than skipping the slot, so the
        // count of dancers on the floor is always the count asked for.
        if (avoidCentre > 0 && Math.abs(x - centre) < avoidCentre) {
            x += x < centre ? -avoidCentre : avoidCentre;
        }
        spots.push({
            x,
            y: row === 0 ? bounds.frontY : bounds.backY,
            // A prime-ish stride so neighbours are never in step.
            phaseMs: (i * 237) % 1000,
        });
    }
    return spots;
}

/**
 * The cone a spotlight throws, as a triangle in scene pixels.
 *
 * `spreadDeg` is the half-angle. The apex is the rig; the base is where the
 * cone meets the floor, which is why it is computed from `length` rather than
 * clipped to the floor line — a cone that stops short reads as a hole in the
 * light.
 */
export function spotlightCone(
    apexX: number,
    apexY: number,
    angleDeg: number,
    length: number,
    spreadDeg: number,
): { x1: number; y1: number; x2: number; y2: number; x3: number; y3: number } {
    const rad = (deg: number) => (deg * Math.PI) / 180;
    const left = rad(angleDeg - spreadDeg);
    const right = rad(angleDeg + spreadDeg);
    return {
        x1: apexX,
        y1: apexY,
        // Angle 0 is straight down, positive is to the right.
        x2: apexX + Math.sin(left) * length,
        y2: apexY + Math.cos(left) * length,
        x3: apexX + Math.sin(right) * length,
        y3: apexY + Math.cos(right) * length,
    };
}

// ─────────────────────────────────────────────────────────────── the floor

/** One tile of the RGB dance floor, in scene pixels. */
export interface FloorTile {
    x: number;
    y: number;
    width: number;
    height: number;
    /**
     * This tile's place in the hue ring, 0..1. Constant for the tile's life:
     * the ring rotates, the tile does not move through it.
     */
    hueOffset: number;
}

/**
 * Lay the dance floor out as a trapezoid — narrower at the back, wider at
 * the front — so a flat rectangle of tiles reads as a floor receding away
 * from the camera rather than as a wall lying down.
 *
 * Pure, and deterministic for the same reason `dancerSpots` is: the floor is
 * the largest moving thing in the room, and "it looked different that time"
 * is not a property you can debug.
 */
export function floorTiles(def: ClubFloorDef, stageWidth: number): FloorTile[] {
    const tiles: FloorTile[] = [];
    if (def.cols <= 0 || def.rows <= 0) return tiles;

    const depth = def.frontY - def.backY;
    for (let row = 0; row < def.rows; row++) {
        const nearEdge = row / def.rows;
        const farEdge = (row + 1) / def.rows;
        const y = def.backY + depth * nearEdge;
        const height = Math.max(1, depth * (farEdge - nearEdge) - def.gapPx);
        // The span is measured at the row's middle, so neighbouring rows
        // overlap slightly instead of showing a stair-step at every seam.
        const t = (row + 0.5) / def.rows;
        const span = stageWidth * (def.backSpan + (def.frontSpan - def.backSpan) * t);
        const left = (stageWidth - span) / 2;
        const step = span / def.cols;
        for (let col = 0; col < def.cols; col++) {
            tiles.push({
                x: left + step * col,
                y,
                width: Math.max(1, step - def.gapPx),
                height,
                hueOffset: wrap01((col + row) * def.tileHueStep),
            });
        }
    }
    return tiles;
}

/** 0..1, for any input, including negatives. */
function wrap01(value: number): number {
    return ((value % 1) + 1) % 1;
}

/**
 * The hue ring the floor rotates through, as packed 0xRRGGBB.
 *
 * Precomputed once because the alternative — `HSVToRGB` per tile per frame —
 * allocates a `Color` object 60 times a second per tile, and a room that
 * garbage-collects is a room that stutters. The ring's size is also the
 * flash-safety knob: more steps is a smaller luminance change per step (see
 * `CLUB_FLOOR`'s WCAG note).
 */
export function hueRing(size: number, saturation: number, value: number): number[] {
    const ring: number[] = [];
    for (let i = 0; i < Math.max(1, size); i++) {
        ring.push(hsvToInt(i / Math.max(1, size), saturation, value));
    }
    return ring;
}

/** HSV (all 0..1) → 0xRRGGBB. Local so the ring needs no Phaser. */
export function hsvToInt(hue: number, saturation: number, value: number): number {
    const h = wrap01(hue) * 6;
    const c = value * saturation;
    const x = c * (1 - Math.abs((h % 2) - 1));
    const m = value - c;
    let r = 0;
    let g = 0;
    let b = 0;
    if (h < 1) [r, g, b] = [c, x, 0];
    else if (h < 2) [r, g, b] = [x, c, 0];
    else if (h < 3) [r, g, b] = [0, c, x];
    else if (h < 4) [r, g, b] = [0, x, c];
    else if (h < 5) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    const to8 = (v: number) => Math.max(0, Math.min(255, Math.round((v + m) * 255)));
    return (to8(r) << 16) | (to8(g) << 8) | to8(b);
}

/**
 * Which step of the ring the floor is on at `elapsedMs`.
 *
 * Returned as an INDEX rather than a colour so the scene can compare it with
 * the previous frame's and skip the repaint entirely: at a 8 s cycle over a
 * 64-step ring this changes ~8 times a second, so ~52 of every 60 frames do
 * no floor work at all.
 *
 * Under the reduced-motion opt-out it is frozen at 0 — the floor keeps its
 * rainbow (every tile has its own `hueOffset`) and stops advancing.
 */
export function floorRingStep(def: ClubFloorDef, elapsedMs: number, reducedMotion: boolean): number {
    if (reducedMotion) return 0;
    const period = Math.max(1, def.cyclePeriodMs);
    const cycles = elapsedMs / period;
    return Math.floor(wrap01(cycles) * def.ringSize) % def.ringSize;
}

/** The colour of one tile, given the ring and where the ring has turned to. */
export function floorTileColour(ring: readonly number[], tile: FloorTile, step: number): number {
    const size = ring.length;
    if (size === 0) return 0xffffff;
    const index = (Math.floor(tile.hueOffset * size) + step) % size;
    return ring[index]!;
}

// ──────────────────────────────────────────────────────────────── the beat

/**
 * The room's beat swell, 0..1, peaking on the beat and decaying to the next.
 *
 * `positionMs` is the audio clock when there is one and the scene clock when
 * there is not, which is why this takes a plain number: the room has to keep
 * breathing while the music is parked behind an autoplay policy.
 *
 * Deliberately a DECAY and not a square wave. The amplitude a caller applies
 * is a few percent of alpha (`CLUB_PULSE.amplitude`), the rate is 2.08 Hz,
 * and neither the shape nor the size of this is a flash under 2.3.1 — see
 * `CLUB_PULSE`.
 */
export function beatPulse(positionMs: number, pulse = CLUB_PULSE): number {
    const beat = Math.max(1, pulse.beatMs);
    const phase = wrap01((positionMs - pulse.offsetMs) / beat);
    // Sharp attack, exponential-ish release: 1 at the beat, ~0 before the next.
    return (1 - phase) ** 3;
}

// ───────────────────────────────────────────────────────────────── the bar

/** Where a stool stands. Scene pixels. */
export interface StoolSpot {
    x: number;
    y: number;
}

/**
 * Stools along the front of the counter, left to right.
 *
 * Clamped INTO the counter rather than allowed to march past its right edge:
 * a stool floating in open floor past the end of the bar is the kind of thing
 * that only shows up on a screenshot, and the count is config.
 */
export function stoolSpots(
    bar: { x: number; width: number; y: number; height: number },
    count: number,
    stepPx: number,
    insetPx: number,
): StoolSpot[] {
    const spots: StoolSpot[] = [];
    if (count <= 0) return spots;
    const limit = bar.x + bar.width - insetPx;
    for (let i = 0; i < count; i++) {
        const x = Math.min(limit, bar.x + insetPx + stepPx * i);
        spots.push({ x, y: bar.y + bar.height + 78 });
    }
    return spots;
}

// ─────────────────────────────────────────────────────── standing in the room

/**
 * Where a club sprite TOUCHES THE FLOOR.
 *
 * `WALKER_FEET_DY` is the districts' constant — the distance from a PMD
 * sprite's origin to the bottom of its Arcade body on a 32² frame — and the
 * only thing this adds is the club's scale. A district draws its Pokémon at
 * scale 1 under a camera zoomed to 3; this room is a painting at zoom 1 and
 * draws them at scale 3 instead, so the same body is three times as many
 * WORLD pixels tall even though it is the same number of screen pixels.
 *
 * Using the districts' constant rather than each sprite's own
 * `displayHeight / 2` is deliberate and is their reasoning, not a new one:
 * PMD frame sizes differ per species AND per animation, so a measured offset
 * makes a dancer pop a row forward and back as its animation changes.
 */
export function clubFeetY(spriteY: number, scale: number): number {
    return spriteY + WALKER_FEET_DY * scale;
}

/**
 * Put a club body on its row — the districts' y-sort (`districtActorDepth`),
 * applied to a scaled sprite.
 *
 * ONE band for everything that stands on this floor: the crowd, the two on
 * the stools, the star, the DJ and the player. One band because they all have
 * to sort against EACH OTHER, and a flat depth per role — which is what this
 * room shipped with — cannot express "in front of" at all: it is the same
 * answer from every side. The player walking down the floor has to pass
 * BEHIND a dancer and then in front of them, and that is only a question a
 * continuous, feet-derived depth can answer.
 *
 * NOT the dungeon's convention (mons at 10, effects at 10.5/9.5). That is a
 * grid scene's rule for a different problem.
 *
 * Guarded on the depth actually changing, like `sortMonByFeet`: Phaser queues
 * a scene-wide display-list sort on every `setDepth`, even one that writes the
 * value it already held, and the player's runs every frame.
 */
export function sortClubActor(
    sprite: { y: number; depth: number; setDepth(depth: number): unknown },
    shadow: { depth: number; setDepth(depth: number): unknown } | undefined,
    scale: number,
): number {
    const depth = districtActorDepth(clubFeetY(sprite.y, scale));
    if (sprite.depth !== depth) sprite.setDepth(depth);
    if (shadow && shadow.depth !== depth - SHADOW_DEPTH_GAP) {
        shadow.setDepth(depth - SHADOW_DEPTH_GAP);
    }
    return depth;
}

/** An Arcade world-bounds rectangle. */
export interface WalkBoundsRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * The Arcade world bounds for a walk box written in SPRITE coordinates.
 *
 * `CLUB_WALK` says where the sprite's own origin may go, because that is what
 * a human can read off the painting ("the floor runs from here to here").
 * `setCollideWorldBounds` constrains the BODY, which on a `HubWorldPlayer` is
 * 16×16 at offset (8,16) on a 32² frame drawn from its centre — so at `scale`
 * the body's top edge is exactly the sprite's `y`, its bottom is the feet, and
 * it reaches `8 * scale` either side of `x`. Converting once, here, is the
 * difference between a box you can reason about and four magic numbers.
 */
export function clubWalkBounds(
    box: { minX: number; maxX: number; minY: number; maxY: number },
    scale: number,
): WalkBoundsRect {
    const halfWidth = (WALKER_FEET_DY / 2) * scale;
    const bodyHeight = WALKER_FEET_DY * scale;
    return {
        x: box.minX - halfWidth,
        y: box.minY,
        width: box.maxX - box.minX + halfWidth * 2,
        height: box.maxY - box.minY + bodyHeight,
    };
}

// ─────────────────────────────────────────────────── hold-to-zoom (the beat)

/**
 * One frame of the camera's approach to its target zoom.
 *
 * An exponential approach — `current += (target - current) * (1 - e^-rate·dt)`
 * — rather than a tween, because the owner wants this TAPPED on the beat:
 *
 * - **Reversible at any instant.** Release halfway in and the next frame
 *   simply approaches 1 from wherever it reached. A tween would have to be
 *   stopped, its remaining duration recomputed, and its easing restarted from
 *   the wrong phase.
 * - **Stateless.** There is nothing to queue, so hitting it four times a
 *   second cannot build a backlog; the target just changes.
 * - **Frame-rate independent.** `dt` is in the exponent, so the zoom takes
 *   the same wall-clock time at 12 fps as at 60. This room measures ~12 under
 *   a software rasteriser, and a zoom that is five times slower there would
 *   be a different feature.
 *
 * `epsilon` lands the last fraction instead of crawling at it forever, which
 * is also what lets the caller park and stop touching the camera at all.
 */
export function approachZoom(
    current: number,
    target: number,
    deltaMs: number,
    rateHz: number,
    epsilon: number,
): number {
    if (deltaMs <= 0) return current;
    const next = current + (target - current) * (1 - Math.exp(-rateHz * (deltaMs / 1000)));
    return Math.abs(target - next) <= epsilon ? target : next;
}
