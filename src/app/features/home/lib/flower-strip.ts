import {
    FLOWER_COLOUR_TINT,
    FLOWER_ROW_SEED_GENES,
    FLOWER_SPECIES,
    FLOWER_SPECIES_DEFS,
    flowerColour,
    flowerSpeciesOf,
} from '../../../shared/config/flower-genetics';
import type { FlowerSpecies, FlowerStage } from '../../../shared/config/flower-genetics';
import { FLOWER_STRIP_FRAMES } from '../../../shared/config/flower-species.config';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { CELL_PX, quarterTurnBox, type RoomOrigin } from '../../../shared/lib/home-draw/furniture-draw';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';

/**
 * A flower's stage strips, as the 2D garden draws them (doc 31 §2.4, the
 * art order's §2) — a PURE module.
 *
 * Every species row carries `stageStrip`: a `base` strip (soil, stem and
 * leaves, never tinted) and a `petals` strip (a white ramp, tinted with the
 * flower's color). Both are five 32×32 frames in `FLOWER_STRIP_FRAMES`
 * order, the plant's feet on pixel row 28. The garden draws ONE frame of
 * each, the stage's, base first and the tinted petals over it.
 */

/** One strip frame's edge, in source px. */
export const FLOWER_STRIP_FRAME_PX = 32;

/** Empty source rows under the plant's feet (it stands on row 28 of 32). */
export const FLOWER_STRIP_FEET_PX = 3;

/** The texture key a strip sheet loads under (`furniture-` counts it in the texture budget). */
export function flowerStripTextureKey(sheet: string): string {
    return `furniture-strip-${sheet}`;
}

/** The name of frame `index` cut out of a strip texture. */
export function flowerStripFrameName(index: number): string {
    return `stage-${index}`;
}

/** Every strip sheet the garden can draw, once each, with the key it loads under. */
export function flowerStripLoads(): { key: string; sheet: string }[] {
    return FLOWER_SPECIES.flatMap(species => {
        const strip = FLOWER_SPECIES_DEFS[species].stageStrip;
        return strip ? [strip.base, strip.petals] : [];
    }).map(sheet => ({ key: flowerStripTextureKey(sheet), sheet }));
}

/** A species' two strip texture keys, or null for a species with no strips. */
export function flowerStripKeys(species: FlowerSpecies): { base: string; petals: string } | null {
    const strip = FLOWER_SPECIES_DEFS[species].stageStrip;
    return strip ? { base: flowerStripTextureKey(strip.base), petals: flowerStripTextureKey(strip.petals) } : null;
}

/** The strip keys of the species a placed row is, or null (not a flower, or no strips). */
export function flowerStripKeysFor(furnitureId: string): { base: string; petals: string } | null {
    const species = flowerSpeciesOf(furnitureId);
    return species ? flowerStripKeys(species) : null;
}

/** The frame a stage draws: its index in `FLOWER_STRIP_FRAMES`. */
export function flowerStripFrame(stage: FlowerStage): number {
    return FLOWER_STRIP_FRAMES.indexOf(stage);
}

/** Seed and sprout frames have an empty petals frame (the art order's §2), so nothing is drawn. */
export function flowerStripHasPetals(stage: FlowerStage): boolean {
    return stage !== 'seed' && stage !== 'sprout';
}

/** Where a strip frame draws: feet-anchored at the bottom middle of the bed's footprint. */
export interface FlowerStripBox {
    /** Bottom-centre of the frame, in world px. */
    x: number;
    y: number;
    /** Drawn size: square, the footprint's narrower edge. */
    size: number;
    /** World px the frame drops below the contact line (its empty rows under the feet). */
    feet: number;
    /** The footprint's bottom row, for the depth band. */
    bottomRow: number;
}

/**
 * The draw box of a bed's strip frame.
 *
 * A strip is drawn at the footprint's size, so a 2×2 bed shows its 32 px
 * frame at 1:1 and a 1×1 bed (the tulip's) at half. The feet come from the
 * STRIP, not from the row's own `feet`: the first five species' rows tuned
 * theirs for the old sway art, which stood on other rows.
 */
export function flowerStripBox(
    def: FurnitureDef,
    item: Pick<PlacedItem, 'x' | 'y' | 'rot' | 'heading'>,
    origin: RoomOrigin,
): FlowerStripBox {
    const footprint = quarterTurnBox(def, item);
    const size = Math.min(footprint.w, footprint.h) * CELL_PX;
    const feet = FLOWER_STRIP_FEET_PX * (size / FLOWER_STRIP_FRAME_PX);
    const bottomRow = footprint.y + footprint.h - 1;
    return {
        x: origin.x + (footprint.x + footprint.w / 2) * CELL_PX,
        y: origin.y + (bottomRow + 1) * CELL_PX + feet,
        size,
        feet,
        bottomRow,
    };
}

/**
 * The radiant sparkle's spot: up and right of the middle of the picture,
 * where the flower head is, and its size. Kept to the picture so a 1×1
 * bed's sparkle is as small as its flower. `box` is a feet-anchored draw
 * box: bottom-centre `x`/`y`, drawn `w`/`h`, and the `feet` it drops.
 */
export function radiantSparkleSpot(box: { x: number; y: number; w: number; h: number; feet: number }): {
    x: number;
    y: number;
    size: number;
} {
    return { x: box.x + box.w * 0.18, y: box.y - box.feet - box.h * 0.6, size: Math.max(3, box.w * 0.22) };
}

/** Frames in a stage strip: one a stage. */
export const FLOWER_STRIP_FRAME_COUNT = FLOWER_STRIP_FRAMES.length;

/** What the editor palette shows for a flower bed: its strips' sheets and the stock's colour. */
export interface FlowerEditorThumb {
    base: string;
    petals: string;
    tint: number;
}

/**
 * A flower bed's palette thumb: the bloom frame of its species' strips,
 * petals in the colour the bed's seed stock blooms. Null for a row that is
 * not a flower bed or whose species has no strips.
 */
export function flowerEditorThumb(furnitureId: string): FlowerEditorThumb | null {
    const species = flowerSpeciesOf(furnitureId);
    const strip = species ? FLOWER_SPECIES_DEFS[species].stageStrip : undefined;
    const genes = FLOWER_ROW_SEED_GENES[furnitureId];
    if (!species || !strip || !genes) return null;
    return { base: strip.base, petals: strip.petals, tint: FLOWER_COLOUR_TINT[flowerColour(species, genes)] };
}
