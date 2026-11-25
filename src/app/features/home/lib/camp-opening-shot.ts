import { HOME_3D } from '../../../shared/config/home-3d.config';
import { CAMP_3D } from '../config/camp-3d.config';
import type { Home3dYardHouse } from '../services/home-3d-overlay.service';
import { camp3dHouseModelId } from './camp-model-ids';

/*
 * The camp's opening shot (owner 2026-11-24, the door ticket's option B):
 * one picture that holds the leader and the front of the player's home
 * together, so the first thing a player sees of their camp is their home,
 * door to the camera. No three.js: the scene hands in the points and the
 * ground's height, and `StageSetCamera.openOn` stands the answer. Outside
 * the folders the 3D chunk's cap measures (`CAMP_3D.maxGzipBytes`,
 * `camp-3d-chunk.spec.ts`), and so importing nothing from
 * `shared/lib/three` (`lakeside-chunk.spec.ts`). `CampOpening`, at the
 * end, is the scene's half: when the shot is decided, worked out again and
 * handed back. The camera clear's ray tests it uses are plain math (a type
 * import of three, no more).
 */

/** The shot: the pivot on the ground, the distance, and whether that distance holds every point. */
export interface CampOpeningShot {
    readonly x: number;
    readonly z: number;
    readonly dist: number;
    readonly holds: boolean;
}

/** A point the shot must hold, world units (`y` up). */
export interface CampShotPoint {
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

/** The lens and the clamps the shot is worked out against: the camp's, bar the canvas's aspect. */
export interface CampShotLens {
    /** The camera's pitch from straight down, radians (`CAMP_3D.camera.pitch`). */
    readonly pitch: number;
    readonly fovDeg: number;
    /** The pivot stands this far over the ground under it. */
    readonly pivotRise: number;
    /** The share of each half-frame kept clear (`HOME_3D.frameMargin`). */
    readonly margin: number;
    /** The canvas's width over its height. */
    readonly aspect: number;
    readonly startDistance: number;
    readonly maxDistance: number;
}

/** The camp's lens at `aspect`. */
export function campShotLens(aspect: number): CampShotLens {
    return {
        pitch: CAMP_3D.camera.pitch,
        fovDeg: CAMP_3D.view.cameraFovDeg,
        pivotRise: CAMP_3D.view.pivotRise,
        margin: HOME_3D.frameMargin,
        aspect,
        startDistance: CAMP_3D.camera.startDistance,
        maxDistance: CAMP_3D.camera.maxDistance,
    };
}

/**
 * The nearest distance at the start stop (azimuth 0, the camera on +Z)
 * that holds every point inside the frame, the margin clear, round a
 * pivot at `pivot` (its ground point; the pivot itself stands
 * `pivotRise` over `pivot.y`).
 *
 * Closed form, as `camp3dEditorDistance` is: with the lens `dist` back
 * along `u = (0, cos p, sin p)` from the pivot, a point `q` (from the
 * pivot) lies `dist - q·u` deep, `q·v` above the centre (`v = (0, sin p,
 * -cos p)`, the screen's up) and `q.x` across, so the distance that puts it
 * on the frame's edge is linear in what it must clear.
 */
export function campHoldDistance(points: readonly CampShotPoint[], pivot: CampShotPoint, lens: CampShotLens): number {
    const reach = Math.tan((lens.fovDeg * Math.PI) / 360) * (1 - lens.margin);
    const cos = Math.cos(lens.pitch);
    const sin = Math.sin(lens.pitch);
    const py = pivot.y + lens.pivotRise;
    let need = 0;
    for (const p of points) {
        const qx = p.x - pivot.x;
        const qy = p.y - py;
        const qz = p.z - pivot.z;
        const up = qy * sin - qz * cos;
        const toward = qy * cos + qz * sin;
        need = Math.max(need, Math.max(Math.abs(up), Math.abs(qx) / lens.aspect) / reach + toward);
    }
    return need;
}

/**
 * The points of the home and the leader the opening shot holds: the
 * leader's feet and head, and the home's front (its two bottom corners on
 * the door line and the doorstep before it), its front's top corners and
 * the top of its back, so the whole house and the path to the door are
 * in the picture. `house` is the house as the camp stands it
 * (`camp3dHouseUpright`: its middle on the door line, its width and
 * height), `depth` how far back from the door line its body runs.
 */
export function campOpeningPoints(
    leader: CampShotPoint,
    house: { readonly x: number; readonly y: number; readonly z: number; readonly w: number; readonly h: number },
    depth: number,
): CampShotPoint[] {
    const { leaderHeight, doorstep } = CAMP_3D.opening;
    const half = house.w / 2;
    const top = house.y + house.h;
    return [
        leader,
        { x: leader.x, y: leader.y + leaderHeight, z: leader.z },
        { x: house.x - half, y: house.y, z: house.z },
        { x: house.x + half, y: house.y, z: house.z },
        { x: house.x, y: house.y, z: house.z + doorstep },
        { x: house.x - half, y: top, z: house.z },
        { x: house.x + half, y: top, z: house.z },
        { x: house.x, y: top, z: house.z - depth },
    ];
}

/**
 * What the shot must SEE, not only hold in its frame: the door (a step in
 * front of the door line, at a stride's height), the middle of the home's
 * front and the leader's head. A shot whose lens has a tree between it and
 * one of these is passed over for one that has not (`camp3dOpeningShot`'s
 * `blocked`): pulled back, the lens can stand behind the camp's edge trees
 * (the Canyon, 2026-11-24).
 */
export function campOpeningSights(
    leader: CampShotPoint,
    house: { readonly x: number; readonly y: number; readonly z: number; readonly h: number },
): CampShotPoint[] {
    return [
        { x: house.x, y: house.y + 0.5, z: house.z + 0.1 },
        { x: house.x, y: house.y + house.h / 2, z: house.z },
        { x: leader.x, y: leader.y + CAMP_3D.opening.leaderHeight, z: leader.z },
    ];
}

/** Where the lens stands for a pivot on the ground at `pivot` and `dist` back, at the start stop. */
function lensAt(pivot: CampShotPoint, dist: number, lens: CampShotLens): CampShotPoint {
    return {
        x: pivot.x,
        y: pivot.y + lens.pivotRise + dist * Math.cos(lens.pitch),
        z: pivot.z + dist * Math.sin(lens.pitch),
    };
}

/**
 * The opening shot, or null when none is wanted: the start framing round
 * the leader (its pivot on the leader's feet, at `startDistance`) already
 * holds every point. Otherwise the pivot is centred across the points and
 * searched along the view's depth for the least distance that holds them,
 * which is the shot's distance, never nearer than `startDistance` and
 * never past `maxDistance` (where even that cannot hold them all, the shot
 * still stands there, centered on them, and `holds` says false).
 *
 * With `sights` and `blocked` (is anything solid on the line from the lens
 * to a point?), the pivot is also searched ACROSS the view, and ranked: one
 * that holds every point within `maxDistance` and whose lens sees every
 * sight, then one that holds them, then the least distance. A clear lens
 * that cannot hold the leader and the home is no shot of them.
 */
export function camp3dOpeningShot(
    leader: CampShotPoint,
    points: readonly CampShotPoint[],
    heightAt: (x: number, z: number) => number,
    lens: CampShotLens,
    sights: readonly CampShotPoint[] = [],
    blocked: (from: CampShotPoint, to: CampShotPoint) => boolean = () => false,
): CampOpeningShot | null {
    if (points.length === 0) return null;
    if (campHoldDistance(points, leader, lens) <= lens.startDistance) return null;
    const xs = points.map(p => p.x);
    const zs = points.map(p => p.z);
    const centre = (Math.min(...xs) + Math.max(...xs)) / 2;
    const { pivotSamples, pivotSlack, acrossSamples, acrossSlack } = CAMP_3D.opening;
    const from = Math.min(...zs) - pivotSlack;
    const to = Math.max(...zs) + pivotSlack;
    // With nothing to see past, the middle across is the least distance: no need to look aside.
    const across = sights.length ? acrossSamples : 1;
    let best = { x: centre, z: (from + to) / 2, need: Number.POSITIVE_INFINITY, rank: 3 };
    for (let j = 0; j < across; j++) {
        const x = across === 1 ? centre : centre - acrossSlack + (2 * acrossSlack * j) / (across - 1);
        for (let i = 0; i < pivotSamples; i++) {
            const z = from + ((to - from) * i) / Math.max(1, pivotSamples - 1);
            const pivot = { x, y: heightAt(x, z), z };
            const need = campHoldDistance(points, pivot, lens);
            const holds = need <= lens.maxDistance;
            const at = lensAt(pivot, Math.min(lens.maxDistance, Math.max(lens.startDistance, need)), lens);
            const rank = holds ? (sights.every(sight => !blocked(at, sight)) ? 0 : 1) : 2;
            if (rank < best.rank || (rank === best.rank && need < best.need)) best = { x, z, need, rank };
        }
    }
    const dist = Math.min(lens.maxDistance, Math.max(lens.startDistance, best.need));
    return { x: best.x, z: best.z, dist, holds: best.need <= lens.maxDistance };
}

/** The camera the opening shot stands on: `StageSetCamera`'s opening half. */
export interface CampOpeningCamera {
    readonly inOpening: boolean;
    readonly inCinematic: boolean;
    openOn(shot: { readonly x: number; readonly z: number; readonly dist: number }): void;
    endOpening(): void;
}

/** A plant's or a rock's solid volume for the lens (`camp-3d-camera-clear.ts`'s `FoliageBound`): an upright cylinder. */
export interface CampLensBound {
    readonly x: number;
    readonly z: number;
    readonly r: number;
    readonly y0: number;
    readonly y1: number;
}

/** The camera clear's ray tests (`camp-3d-camera-clear.ts`), which the scene hands in. */
export interface CampLensClear {
    insideAnyBound(p: CampShotPoint, bounds: readonly CampLensBound[], margin: number): boolean;
    armInterval(pivot: CampShotPoint, lens: CampShotPoint, bound: CampLensBound, margin: number): readonly [number, number] | null;
}

/** The leader as the camp draws it: its anchor on the ground and its feet's height, world units. */
export interface CampOpeningLeader {
    readonly anchor: { readonly x: number; readonly z: number };
    readonly feetY: number;
}

/** The house as the camp stands it (`camp3dHouseUpright`): its middle on the door line, its width and height. */
export interface CampUprightHouse {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
    readonly h: number;
}

/** What the camp hands in for a shot, or null when it wants none (no home, the editor up). */
export interface CampOpeningInput {
    readonly house: Pick<Home3dYardHouse, 'structure' | 'intended' | 'modelScale' | 'modelSetbacks'>;
    readonly upright: CampUprightHouse;
    /** The framed share of the canvas, width over height; no shot while it is not positive (no canvas yet). */
    readonly aspect: number;
    readonly world: { heightAt(x: number, z: number): number };
    /** The plants and rocks the lens keeps clear of (the camera clear's). */
    readonly bounds: readonly CampLensBound[];
}

/**
 * The opening shot for `leader` and `input`, and the door the foliage fade
 * keeps in sight while it stands. A tree between the pulled-back lens and a
 * sight is a shot to pass over, and so is a lens the clear arm would pull
 * in (inside a bound), and one that has the house itself in front of the
 * leader (the Garden): its body, narrowed to stand clear of the door's
 * sights.
 */
export function campOpeningFor(
    leader: CampOpeningLeader,
    input: CampOpeningInput,
    clear: CampLensClear,
): { readonly shot: CampOpeningShot | null; readonly door: CampShotPoint } {
    const { house, upright: at, bounds } = input;
    const feet = { x: leader.anchor.x, y: leader.feetY, z: leader.anchor.z };
    const setback = house.modelSetbacks?.[camp3dHouseModelId(house)];
    // How far back from the door line the body runs: the model's measure where it has one, else as deep as it is wide.
    const depth = setback !== undefined ? setback * 2 * (house.modelScale ?? 1) : at.w;
    const sights = campOpeningSights(feet, at);
    const { margin } = CAMP_3D.cameraClear.arm;
    const body: CampLensBound = { x: at.x, z: at.z - depth / 2, r: (Math.min(at.w, depth) / 2) * 0.9, y0: at.y, y1: at.y + at.h };
    const shot = input.aspect > 0
        ? camp3dOpeningShot(feet, campOpeningPoints(feet, at, depth), (x, z) => input.world.heightAt(x, z), campShotLens(input.aspect), sights,
            (from, to) => clear.insideAnyBound(from, bounds, margin) || clear.armInterval(to, from, body, 0) !== null
                || bounds.some(bound => clear.armInterval(to, from, bound, margin) !== null))
        : null;
    return { shot, door: sights[0] };
}

/**
 * The scene's half of the opening shot (owner 2026-11-24): cut to on the
 * first drawn frame with a leader, and handed back to the follow at the
 * leader's first step (`CAMP_3D.opening.firstStep`). No shot when the start
 * framing already holds the home, with no home, or while the editor or a
 * story's director has the camera (`input` answers null, or the camera is
 * in a cinematic). A player's own camera input ends it in the camera.
 */
export class CampOpening<L extends CampOpeningLeader> {
    private decided = false;
    /** The leader when the shot was cut to, whose first step hands back; null with no shot standing. */
    private leader: L | null = null;
    private door: CampShotPoint | null = null;

    constructor(
        private readonly camera: CampOpeningCamera,
        private readonly clear: CampLensClear,
        private readonly input: () => CampOpeningInput | null,
    ) {}

    /** Every drawn frame with a leader. */
    step(leader: L): void {
        if (!this.decided) {
            this.decided = true;
            if (this.cut(leader)) this.leader = leader;
            return;
        }
        const standing = this.leader;
        if (!standing) return;
        if (this.camera.inOpening && Math.hypot(leader.anchor.x - standing.anchor.x, leader.anchor.z - standing.anchor.z) > CAMP_3D.opening.firstStep) {
            this.camera.endOpening();
        }
        if (!this.camera.inOpening) this.leader = null;
    }

    /**
     * The plants and rocks the lens keeps clear of changed under a standing
     * shot (a scenery model landed, a setting thinned the forest): work it
     * out again, so the clear arm never pulls its lens in.
     */
    reframe(): void {
        if (this.leader && this.camera.inOpening) this.cut(this.leader);
    }

    /** What the foliage fade keeps in sight: the door while the shot stands, else null (the pivot). */
    get focus(): CampShotPoint | null {
        return this.camera.inOpening ? this.door : null;
    }

    private cut(leader: L): boolean {
        const input = this.camera.inCinematic ? null : this.input();
        const framed = input ? campOpeningFor(leader, input, this.clear) : null;
        if (!framed?.shot) return false;
        this.door = framed.door;
        this.camera.openOn(framed.shot);
        return true;
    }
}
