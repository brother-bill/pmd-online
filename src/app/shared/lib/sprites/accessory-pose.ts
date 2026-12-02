import type { Direction8 } from '../../types/grid';
import { PMD_DIRECTIONS } from '../grid/grid-util';

export interface SnapPoint { x: number; y: number }
export type AccessoryAnchor = 'head' | 'body' | 'leftHand' | 'rightHand';
export type AccessorySlot = 'hat' | 'face' | 'neck';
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
}

export function resolveAccessoryPose(
    definition: AccessoryDefinition,
    frame: AccessoryFrame,
    offsets: OffsetData | undefined,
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
    // Select by explicit row id, not array position: sparse direction sheets are legal.
    const point = anchorPoint(
        offsets?.find(row => row.direction === frame.directionIndex)?.frames[frame.index],
        definition.anchor,
    );
    if (!point) return null; // Never leave yesterday's hat floating at an old anchor.
    return {
        x: point.x + placement.offset.x,
        y: point.y + placement.offset.y,
        rotation: placement.rotation * Math.PI / 180,
        layer: placement.layer,
    };
}
