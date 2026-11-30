import { hasSprite } from '../../config/sprite-coverage';
import { NO_BODY_POINT_DEX_NOS, NO_HAND_POINT_DEX_NOS, SOME_BARE_FRAME_DEX_NOS, SOME_HAND_POINT_DEX_NOS } from '../../config/sprite-joint-coverage';
import { accessoryFrame, type AccessoryFrame, type OffsetData, type OffsetFrame, type SnapPoint } from './accessory-pose';

/**
 * A body's joint points on screen, read off the same per-species data PMD
 * uses to hold an item or place an effect: SpriteCollab's `Offsets` sheet
 * for every animation, loaded beside each atlas as
 * `<Anim>-Offsets-Data.json` (`PokemonSpriteManager.getFrameOffsetData`),
 * per direction and frame: `red` the left hand, `blue` the right, `black`
 * the head and `green` the body (the reading `accessory-pose.ts` makes for
 * the wardrobe). Every species has them, so whatever stands there, a
 * Partner of any species, a Keeper, the Substitute a sprite-less species
 * stands as, is read the same way and nothing is drawn per species.
 *
 * What a joint falls back to, frame by frame:
 * - `hands`: both hand dots (or the one there is), else the body dot;
 * - `neck`: a point `neckShare` of the way from the head dot to the body
 *   dot, else the body dot;
 * - and with no body dot, or no offsets loaded yet, the frame's center.
 *
 * Which species fall back on some frames is recorded by the CDN sweep in
 * `sprite-joint-coverage.ts` (`pnpm run sync:sprite-joints`).
 *
 * A reader parses a frame's dots only when the displayed frame (or the
 * offsets) changed, as `PokemonAccessoryRig` does, and writes world points
 * into a buffer it owns: nothing is allocated per frame.
 */

/** Which joint a chain (or anything else) is bound to. */
export type BodyJoint = 'hands' | 'neck';

/** Where the points actually came from this frame. */
export type JointSource = 'hands' | 'neck' | 'body' | 'center';

/** The live sprite a joint is read off: its displayed frame and its transform. */
export interface JointSprite {
    readonly active: boolean;
    readonly visible: boolean;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly displayOriginX: number;
    readonly displayOriginY: number;
    readonly scaleX: number;
    readonly scaleY: number;
    readonly rotation: number;
    readonly flipX: boolean;
    readonly flipY: boolean;
    readonly depth: number;
    readonly alpha: number;
    readonly frame: { readonly name: string | number };
    readonly texture: { readonly key: string };
}

/**
 * A body whose joints can be read: the sprite on screen, and its offsets
 * for a displayed atlas (`PMDAnimationDriver.frameOffsets`). A stand-in
 * body with no offsets returns undefined, and reads as its center.
 */
export interface JointBody {
    readonly sprite: JointSprite;
    offsets(animation: string, textureKey: string): OffsetData | undefined;
}

/** How far from the head dot toward the body dot the neck sits (the head dot is the face's middle). */
export const NECK_SHARE = 0.4;

/** The centroid of one color's dots (several pixels are one marker), or null. */
export function dotCentroid(frame: OffsetFrame | undefined, color: keyof OffsetFrame, out: SnapPoint): boolean {
    const points = frame?.[color];
    if (!points?.length) return false;
    let x = 0;
    let y = 0;
    for (const point of points) {
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
        x += point.x;
        y += point.y;
    }
    out.x = x / points.length;
    out.y = y / points.length;
    return true;
}

/** Up to two joint points of one frame, in untrimmed frame pixels. */
export interface FrameJointPoints {
    count: number;
    source: JointSource;
    readonly points: [SnapPoint, SnapPoint];
}

export function newFrameJointPoints(): FrameJointPoints {
    return { count: 0, source: 'center', points: [{ x: 0, y: 0 }, { x: 0, y: 0 }] };
}

const scratchHead: SnapPoint = { x: 0, y: 0 };
const scratchBody: SnapPoint = { x: 0, y: 0 };

/**
 * A joint's points in one frame's pixels, with its fallbacks: hands (both
 * dots, or the one), the neck (head toward body), the body dot, and the
 * frame center (`width`, `height`: the untrimmed frame's size).
 */
export function frameJointPoints(frame: OffsetFrame | undefined, joint: BodyJoint, width: number, height: number, out: FrameJointPoints): FrameJointPoints {
    out.count = 0;
    const [first, second] = out.points;
    if (joint === 'hands') {
        // Left hand first, then right: a chain's two strands keep their sides.
        if (dotCentroid(frame, 'red', first)) out.count = 1;
        if (dotCentroid(frame, 'blue', out.count === 0 ? first : second)) out.count++;
        if (out.count > 0) {
            out.source = 'hands';
            return out;
        }
    } else if (dotCentroid(frame, 'black', scratchHead) && dotCentroid(frame, 'green', scratchBody)) {
        first.x = scratchHead.x + (scratchBody.x - scratchHead.x) * NECK_SHARE;
        first.y = scratchHead.y + (scratchBody.y - scratchHead.y) * NECK_SHARE;
        out.count = 1;
        out.source = 'neck';
        return out;
    }
    if (dotCentroid(frame, 'green', first)) {
        out.count = 1;
        out.source = 'body';
        return out;
    }
    first.x = width / 2;
    first.y = height / 2;
    out.count = 1;
    out.source = 'center';
    return out;
}

/** The offsets row for a displayed frame, matched by its direction id (sparse sheets are legal), or undefined. */
export function offsetFrameFor(offsets: OffsetData | undefined, frame: AccessoryFrame | null): OffsetFrame | undefined {
    if (!frame || !offsets) return undefined;
    for (const row of offsets) if (row.direction === frame.directionIndex) return row.frames[frame.index];
    return undefined;
}

/**
 * Frame pixels to world, the body's own transform: its flip, origin, scale
 * and rotation (`PokemonAccessoryRig.update`'s formula).
 */
export function frameToWorld(sprite: JointSprite, point: SnapPoint, out: SnapPoint): SnapPoint {
    const x = ((sprite.flipX ? sprite.width - point.x : point.x) - sprite.displayOriginX) * sprite.scaleX;
    const y = ((sprite.flipY ? sprite.height - point.y : point.y) - sprite.displayOriginY) * sprite.scaleY;
    const cos = Math.cos(sprite.rotation);
    const sin = Math.sin(sprite.rotation);
    out.x = sprite.x + x * cos - y * sin;
    out.y = sprite.y + x * sin + y * cos;
    return out;
}

/**
 * Reads one joint of one body, every frame, into world points it owns.
 * The frame's dots are re-read only when the displayed frame or its
 * offsets changed (an offsets file arriving after the atlas counts).
 */
export class BodyJointReader {
    /** The joint's points in world px this frame; `count` of `world` are live. */
    readonly world: [SnapPoint, SnapPoint] = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
    private readonly local = newFrameJointPoints();
    private lastFrameName: string | number | null = null;
    private lastOffsets: OffsetData | undefined;
    private lastWidth = -1;
    private lastHeight = -1;
    private parsed: AccessoryFrame | null = null;

    constructor(
        readonly body: JointBody,
        readonly joint: BodyJoint,
    ) {}

    /** How many points `world` holds (0 once the body is gone). */
    get count(): number {
        return this.body.sprite.active ? this.local.count : 0;
    }

    /** Where this frame's points came from. */
    get source(): JointSource {
        return this.local.source;
    }

    /** Read this frame's points into `world`; false once the body is gone. */
    read(): boolean {
        const sprite = this.body.sprite;
        if (!sprite.active) return false;
        const name = sprite.frame.name;
        if (name !== this.lastFrameName) {
            this.lastFrameName = name;
            this.parsed = accessoryFrame(name);
            // A new frame: its offsets are fetched again below.
            this.lastOffsets = undefined;
            this.lastWidth = -1;
        }
        const offsets = this.parsed ? this.body.offsets(this.parsed.animation, sprite.texture.key) : undefined;
        if (offsets !== this.lastOffsets || sprite.width !== this.lastWidth || sprite.height !== this.lastHeight) {
            this.lastOffsets = offsets;
            this.lastWidth = sprite.width;
            this.lastHeight = sprite.height;
            frameJointPoints(offsetFrameFor(offsets, this.parsed), this.joint, sprite.width, sprite.height, this.local);
        }
        for (let i = 0; i < this.local.count; i++) frameToWorld(sprite, this.local.points[i], this.world[i]);
        return true;
    }
}

/**
 * Where a chain on a species' hands falls back to on the frames without a
 * hand dot, by the CDN sweep (`sprite-joint-coverage.ts`): `none` (every
 * frame has one), `body` (the body dot), or `center` (some frames carry no
 * dot at all: the frame's center). A species with no sprite stands as the
 * Substitute (dex 0) and is read as it.
 */
export type HandJointFallback = 'none' | 'body' | 'center';

export function handJointFallback(dexNo: number): HandJointFallback {
    const id = hasSprite(dexNo) ? dexNo : 0;
    if (SOME_BARE_FRAME_DEX_NOS.has(id) || NO_BODY_POINT_DEX_NOS.has(id)) return 'center';
    if (NO_HAND_POINT_DEX_NOS.has(id) || SOME_HAND_POINT_DEX_NOS.has(id)) return 'body';
    return 'none';
}
