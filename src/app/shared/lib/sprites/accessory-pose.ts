import { ACCESSORY_FIT_RULES } from '@singularity/pmd-contracts';
import type { AccessoryFit, AccessorySlotFit } from '@singularity/pmd-contracts';
import type { Direction8 } from '../../types/grid';
import { PMD_DIRECTIONS } from '../grid/grid-util';
import { lensCut } from './eyewear-lenses';
import { usesBodyFit } from './fitted-facings';
import type { AccessorySlot } from './fitted-facings';
import type { LensCut, LensView } from './eyewear-lenses';

export interface SnapPoint { x: number; y: number }
export type AccessoryAnchor = 'head' | 'body' | 'leftHand' | 'rightHand';
export type { AccessorySlot };
/** Every slot, in the order the wardrobe lists them. */
export const ACCESSORY_SLOTS: readonly AccessorySlot[] = ['hat', 'face', 'neck'];
export type OffsetFrame = Partial<Record<'black' | 'green' | 'red' | 'blue', readonly SnapPoint[]>>;
export type OffsetData = readonly { direction: number; frames: readonly OffsetFrame[] }[];

const ANCHOR_COLOR = { head: 'black', body: 'green', leftHand: 'red', rightHand: 'blue' } as const;

export interface AccessoryPlacement {
    /** Untrimmed body-frame pixels, added to the anchor before body transforms. */
    offset: SnapPoint;
    /** Authored degrees, clockwise. The dots themselves encode no angle. */
    rotation: number;
    layer: 'front' | 'behind';
    hidden: boolean;
    /**
     * Drawn only on a body whose seat for this facing was measured
     * (`CosmeticBodyFit`), hidden elsewhere. Glasses behind the head facing
     * away need the head's real eye line: the default seat, read off a dot
     * that is mid-skull from behind, would hold them in the air over it.
     */
    seatedOnly?: boolean;
    /**
     * Eyewear: how the pair is seen in this facing (`eyewear-lenses.ts`).
     * `profile` draws the near lens and the temple arm, `quarter` the near
     * lens in full and the far one foreshortened. Cut from the piece's own
     * pixels; straight on and away it is ignored and the drawing is as
     * authored.
     */
    lenses?: LensView;
}

export interface AccessoryFrameRule {
    animation: string;
    direction?: Direction8;
    /** Zero-based atlas frame numbers. Omit for the whole animation. */
    frames?: readonly number[];
    placement: Partial<AccessoryPlacement>;
}

export interface AccessoryDefinition {
    id: string;
    /** One piece per slot. `face` rides the HEAD dot with an offset — approximate by design (doc 45 §16.7). */
    slot: AccessorySlot;
    anchor: AccessoryAnchor;
    /**
     * Who may wear it (doc 45 §16.7, settling doc 42 §10.3). `'free'` — the
     * default — is in every wardrobe; `'earned'` is a reward, worn only once
     * it is in the player's owned set (`PmdTownRecords.wardrobe`). A peer's
     * piece is drawn whatever the viewer owns.
     */
    unlock?: 'free' | 'earned';
    /**
     * For an earned piece: what grants it — a café milestone, or `'wares'`
     * (`WARDROBE_WARES`) for a piece bought off Kecleon Wares' Wardrobe shelf.
     * Its locked hint is `story.wardrobe.earn.<earnedBy>`.
     */
    earnedBy?: string;
    /** For a Wares piece: its price band, `BALANCE.wardrobePrice[waresTier]`. */
    waresTier?: 'plain' | 'fancy';
    placement: AccessoryPlacement;
    directions?: Partial<Record<Direction8, Partial<AccessoryPlacement>>>;
    /** Applied in order after the direction override. */
    frameRules?: readonly AccessoryFrameRule[];
    /** Attachment point in the accessory's pixel art. */
    pivot: SnapPoint;
    /** Small original pixel art, baked once into a shared Phaser texture. */
    pixels: readonly string[];
    /**
     * The piece IS a light (the halo), so it keeps full brightness when the
     * town darkens. Everything else is lit exactly like the body wearing it
     * (`PokemonAccessoryRig`); a piece is never emissive just for being gold.
     */
    emissive?: true;
}

export interface AccessoryFrame {
    animation: string;
    direction: Direction8;
    directionIndex: number;
    index: number;
}

/** Read the DISPLAYED atlas frame, including animation/direction fallbacks. */
export function accessoryFrame(name: string | number): AccessoryFrame | null {
    const match = /^(.*)-Anim_(\d{3})_(\d{3})\.png$/.exec(String(name));
    if (!match) return null;
    const directionIndex = Number(match[2]);
    if (directionIndex > 7) return null;
    const direction = PMD_DIRECTIONS[directionIndex];
    return { animation: match[1], direction, directionIndex, index: Number(match[3]) };
}

/**
 * Multiple coloured pixels are one marker cluster; use its centroid. Exported
 * for Dev tools' cosmetics preview, which draws the dot a piece rides.
 */
export function anchorPoint(frame: OffsetFrame | undefined, anchor: AccessoryAnchor): SnapPoint | null {
    const points = frame?.[ANCHOR_COLOR[anchor]];
    if (!points?.length) return null;
    let x = 0;
    let y = 0;
    for (const point of points) {
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
        x += point.x;
        y += point.y;
    }
    return { x: x / points.length, y: y / points.length };
}

export interface AccessoryPose extends SnapPoint {
    rotation: number;
    layer: 'front' | 'behind';
    /** The lens cut this facing draws (`accessoryArt`), or undefined for the drawing as authored. */
    lenses?: LensCut;
}

/** The dot each slot rides: a hat and a face piece the head, a neck piece the body. */
export const SLOT_ANCHOR: Readonly<Record<AccessorySlot, AccessoryAnchor>> = { hat: 'head', face: 'head', neck: 'body' };

/** Eight facings from the right-hand side's x (left mirrored, straight on and away 0) and one y. */
function mirroredSeats(y: number, right: Partial<Record<'down-right' | 'right' | 'up-right', number>>): Readonly<Record<Direction8, SnapPoint>> {
    const at = (x: number) => ({ x, y });
    // `0 - x`, not `-x`: a seat of 0 mirrors to 0, never -0.
    const mirror = (x: number | undefined) => at(0 - (x ?? 0));
    return {
        down: at(0), up: at(0),
        'down-right': at(right['down-right'] ?? 0), 'down-left': mirror(right['down-right']),
        right: at(right.right ?? 0), left: mirror(right.right),
        'up-right': at(right['up-right'] ?? 0), 'up-left': mirror(right['up-right']),
    };
}

/**
 * Where a slot's piece sits from its dot when the body has no measured seat:
 * the café's seats (doc 45 §16.7), tuned once on the six town regulars' Idle
 * frames, where the head dot is the mouth. A hat's brim 7px above it and back
 * off the snout in profile; glasses 3px above it, further back; a neck piece
 * on the body dot, swung toward the facing in profile.
 *
 * The catalogue writes every offset against these, so a piece's offset minus
 * its slot's seat is what that piece adds of its own (the beret one row
 * lower, the halo three higher, the monocle on one eye), and
 * `resolveAccessoryPose` adds that to a body's measured seat instead.
 */
export const DEFAULT_SLOT_SEATS: Readonly<Record<AccessorySlot, Readonly<Record<Direction8, SnapPoint>>>> = {
    hat: mirroredSeats(-7, { 'down-right': -1, right: -2 }),
    face: mirroredSeats(-3, { 'down-right': -2, right: -4 }),
    neck: mirroredSeats(0, { right: 3 }),
};

/**
 * One body's measured seats (`cosmetic-fit.generated.ts`, written by
 * `pnpm run audit:cosmetics -- --write`): per slot, per sheet row (down
 * first, clockwise), where that slot's piece sits relative to its dot. Null
 * where nothing could be read; that facing keeps `DEFAULT_SLOT_SEATS`.
 */
export type CosmeticSeatRow = readonly (SnapPoint | null)[];
export type CosmeticBodyFit = Readonly<Partial<Record<AccessorySlot, CosmeticSeatRow>>>;

/**
 * The offset from the dot a piece is drawn at in one facing: its own offset,
 * moved from the slot's default seat onto the body's measured one when there
 * is one. With no fit (a body not measured, a facing with nothing read) it is
 * exactly the catalogue's offset, so an unmeasured body sits where it always
 * did.
 */
export function seatedOffset(
    definition: AccessoryDefinition,
    direction: Direction8,
    directionIndex: number,
    offset: SnapPoint,
    fit: CosmeticBodyFit | undefined,
): SnapPoint {
    const seat = measuredSeat(definition, directionIndex, fit);
    if (!seat) return offset;
    const base = DEFAULT_SLOT_SEATS[definition.slot][direction];
    return { x: offset.x - base.x + seat.x, y: offset.y - base.y + seat.y };
}

/**
 * The body's measured seat for a piece's slot in one facing, or null (the
 * default seat applies). On a diagonal only a hat has one (`usesBodyFit`:
 * off for glasses by the owner's review of 2026-12-03).
 */
export function measuredSeat(definition: AccessoryDefinition, directionIndex: number, fit: CosmeticBodyFit | undefined): SnapPoint | null {
    if (definition.anchor !== SLOT_ANCHOR[definition.slot]) return null;
    const direction: Direction8 | undefined = PMD_DIRECTIONS[directionIndex];
    if (!direction || !usesBodyFit(direction, definition.slot)) return null;
    return fit?.[definition.slot]?.[directionIndex] ?? null;
}

const MIRRORED_FACINGS: ReadonlySet<Direction8> = new Set(ACCESSORY_FIT_RULES.facingsMirrored);

/**
 * The player's nudge in one facing's frame pixels (pmd-contracts
 * `accessory-fit.ts`): `x` is stored as seen from the front, so the facings
 * in `ACCESSORY_FIT_RULES.facingsMirrored` (the left side, and straight up)
 * draw it negated, and in profile it moves the piece along the snout. `y` is
 * the same in every facing.
 */
export function nudgeOffset(nudge: AccessorySlotFit, direction: Direction8): SnapPoint {
    // `0 - x`, not `-x`: a nudge of 0 mirrors to 0, never -0.
    return { x: MIRRORED_FACINGS.has(direction) ? 0 - nudge.x : nudge.x, y: nudge.y };
}

/**
 * THE placement: where a worn piece's pivot lands on one displayed frame, in
 * untrimmed frame pixels, and on which side of the body it draws. Every
 * Phaser body that wears anything (the dungeon's, the town's, a party
 * ghost, the café's crowd, the club, the preview) reaches it through
 * `PokemonAccessoryRig`. The anchor is the frame's own dot, so a piece
 * follows the head frame by frame; `fit` moves the seat per facing.
 *
 * `nudge` is the look's player nudges (parent #7316), and the piece's slot's
 * is applied LAST: after the facing's seat and the catalog's offset
 * (`seatedOffset`) and after the frame rules, so a nudged piece still follows
 * the dot frame by frame and sits on each facing's own seat. `x` mirrors per
 * facing (`nudgeOffset`), `y` is added as is, the rotation is added to the
 * authored one, and a `front` or `behind` layer replaces the placement's in
 * every facing (`auto` keeps it). A placement that is hidden (the necklace
 * from behind, anything during Sleep, Faint or Tumble) stays hidden: the
 * nudge is never read for it. With no nudge for the slot the pose is exactly
 * what it was before nudges existed.
 */
export function resolveAccessoryPose(
    definition: AccessoryDefinition,
    frame: AccessoryFrame,
    offsets: OffsetData | undefined,
    fit?: CosmeticBodyFit,
    nudge?: AccessoryFit,
): AccessoryPose | null {
    const placement = { ...definition.placement, ...definition.directions?.[frame.direction] };
    for (const rule of definition.frameRules ?? []) {
        if (rule.animation === frame.animation &&
            (!rule.direction || rule.direction === frame.direction) &&
            (!rule.frames || rule.frames.includes(frame.index))) {
            Object.assign(placement, rule.placement);
        }
    }
    if (placement.hidden) return null;
    if (placement.seatedOnly && !measuredSeat(definition, frame.directionIndex, fit)) return null;
    // Select by explicit row id, not array position: sparse direction sheets are legal.
    const point = anchorPoint(
        offsets?.find(row => row.direction === frame.directionIndex)?.frames[frame.index],
        definition.anchor,
    );
    if (!point) return null; // Never leave yesterday's hat floating at an old anchor.
    const offset = seatedOffset(definition, frame.direction, frame.directionIndex, placement.offset, fit);
    const lenses = lensCut(placement.lenses, frame.direction);
    const pose: AccessoryPose = {
        x: point.x + offset.x,
        y: point.y + offset.y,
        rotation: placement.rotation * Math.PI / 180,
        layer: placement.layer,
        ...(lenses ? { lenses } : {}),
    };
    const slotNudge = nudge?.[definition.slot];
    return slotNudge ? applyNudge(pose, placement.rotation, slotNudge, frame.direction) : pose;
}

/**
 * One slot's nudge on a resolved pose. Each part is applied only when it
 * moves something, so a default nudge leaves every number as it was (no
 * float re-rounding of the rotation, no -0 turned into 0).
 */
function applyNudge(pose: AccessoryPose, authoredDegrees: number, nudge: AccessorySlotFit, direction: Direction8): AccessoryPose {
    const shift = nudgeOffset(nudge, direction);
    return {
        ...pose,
        ...(shift.x !== 0 ? { x: pose.x + shift.x } : {}),
        ...(shift.y !== 0 ? { y: pose.y + shift.y } : {}),
        ...(nudge.rotation !== 0 ? { rotation: (authoredDegrees + nudge.rotation) * Math.PI / 180 } : {}),
        ...(nudge.layer !== 'auto' ? { layer: nudge.layer } : {}),
    };
}
