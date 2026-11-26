/**
 * Which dungeon-atlas frames a 3D room surface could be built from (#4727,
 * ticket T1: tooling and evidence only, nothing here is drawn yet).
 *
 * A tileset atlas names its frames the way `DungeonTileset` parses them:
 *
 *   tileset_<variant>_<section>_<index>                          a base tile
 *   tileset_<variant>_frame<n>_<seq>.<ticks>_<section>_<index>   one animation frame
 *
 * `index` is a DTEF autotile index, the answer of the 47-rule table in
 * `DungeonTileSelector` for a cell's 8-neighbor mask. The indices this file
 * asks for come from that table (`getTileIndexFromMask`), never from a copy
 * of it: the solid middle (every neighbor the same terrain) and the two
 * straight edges a wall face needs, the mass edge open to the south and the
 * one open to the north.
 *
 * By that table index 7 is the solid middle and index 0 is the top-left
 * corner (east, south and south-east the same). `interior-set.ts` and
 * `gate-thumb.ts` take the solid middle from `solidMiddleTileIndex()`
 * (`dungeon-tile-selector.ts`); `home-3d-art.ts` weaves each 3D room face
 * from these roles (`home-3d-surface-weave.ts`, T2) and falls back to the
 * solid middle alone.
 * `scripts/survey-home-surfaces.ts` cuts both from real atlases so the
 * later tickets can see which is which.
 *
 * Pure: frame names in, a survey out. The survey script and its spec are
 * the only callers.
 */

import { DmaNeighbor, DungeonTileSelector } from '../../../dungeon/lib/dungeon-renderer/dungeon-tile-selector';

/** The two room surfaces a swatch re-skins. */
export type SurfaceSection = 'wall' | 'floor';

export const SURFACE_SECTIONS: readonly SurfaceSection[] = ['wall', 'floor'];

const ATLAS_SECTIONS = 'wall|secondary|floor';
const BASE_FRAME = new RegExp(`^tileset_([A-Za-z0-9_]+?)_(${ATLAS_SECTIONS})_(\\d+)$`);
const ANIM_FRAME = new RegExp(`^tileset_([A-Za-z0-9_]+?)_frame(\\d+)_(\\d+)\\.(\\d+)_(${ATLAS_SECTIONS})_(\\d+)$`);

/** One atlas frame name, read. */
export type TilesetFrame =
    | { readonly kind: 'base'; readonly variant: string; readonly section: string; readonly index: number }
    | {
          readonly kind: 'anim';
          readonly variant: string;
          readonly section: string;
          readonly index: number;
          /** The `frame<n>` group: which animation of the tile. */
          readonly animation: number;
          /** Its place in that animation. */
          readonly seq: number;
          /** How long it shows, in 60 Hz ticks. */
          readonly ticks: number;
      };

/** Read one frame name, or null for a frame that is not a tileset tile. */
export function parseTilesetFrame(name: string): TilesetFrame | null {
    const anim = ANIM_FRAME.exec(name);
    if (anim) {
        return {
            kind: 'anim',
            variant: anim[1],
            animation: Number(anim[2]),
            seq: Number(anim[3]),
            ticks: Number(anim[4]),
            section: anim[5],
            index: Number(anim[6]),
        };
    }
    const base = BASE_FRAME.exec(name);
    if (base) return { kind: 'base', variant: base[1], section: base[2], index: Number(base[3]) };
    return null;
}

/** The neighbor masks a room surface reads, by role. */
export const SURFACE_MASKS = {
    /** Every neighbor the same terrain. */
    solidMiddle:
        DmaNeighbor.NORTH_WEST |
        DmaNeighbor.NORTH |
        DmaNeighbor.NORTH_EAST |
        DmaNeighbor.WEST |
        DmaNeighbor.EAST |
        DmaNeighbor.SOUTH_WEST |
        DmaNeighbor.SOUTH |
        DmaNeighbor.SOUTH_EAST,
    /** The mass's bottom edge: open to the south (NW|N|NE|W|E). */
    openSouth: DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.WEST | DmaNeighbor.EAST,
    /** The mass's top edge: open to the north (W|E|SW|S|SE). */
    openNorth: DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
} as const;

export type SurfaceRole = keyof typeof SURFACE_MASKS;

export const SURFACE_ROLES: readonly SurfaceRole[] = ['solidMiddle', 'openSouth', 'openNorth'];

/** The DTEF index of each role, as the 47-rule table answers it. */
export function surfaceFrameIndices(selector = new DungeonTileSelector()): Readonly<Record<SurfaceRole, number>> {
    return {
        solidMiddle: selector.getTileIndexFromMask(SURFACE_MASKS.solidMiddle),
        openSouth: selector.getTileIndexFromMask(SURFACE_MASKS.openSouth),
        openNorth: selector.getTileIndexFromMask(SURFACE_MASKS.openNorth),
    };
}

/** One role's frames in one section. */
export interface SurfaceRoleFrames {
    readonly index: number;
    /** Variants that carry the base tile at this index, sorted. */
    readonly variants: readonly string[];
    /** Variants whose tile at this index is animated, sorted. */
    readonly animatedVariants: readonly string[];
    /** The base frame names, in `variants` order. */
    readonly frames: readonly string[];
}

export interface SectionSurfaceFrames {
    readonly section: SurfaceSection;
    readonly solidMiddle: SurfaceRoleFrames;
    /** The straight edges a wall face is built from. */
    readonly edges: { readonly openSouth: SurfaceRoleFrames; readonly openNorth: SurfaceRoleFrames };
    /** Which of the three role indices are animated in any variant, ascending. */
    readonly animatedIndices: readonly number[];
}

export type SurfaceFrameSurvey = Readonly<Record<SurfaceSection, SectionSurfaceFrames>>;

const byVariant = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

/** Survey an atlas's frame names for the wall and floor tiles a room surface could use. */
export function surveySurfaceFrames(
    frameNames: Iterable<string>,
    indices: Readonly<Record<SurfaceRole, number>> = surfaceFrameIndices(),
): SurfaceFrameSurvey {
    const base = new Map<string, Set<string>>();
    const animated = new Map<string, Set<string>>();
    const add = (map: Map<string, Set<string>>, key: string, variant: string): void => {
        const set = map.get(key) ?? new Set<string>();
        set.add(variant);
        map.set(key, set);
    };
    for (const name of frameNames) {
        const frame = parseTilesetFrame(name);
        if (!frame) continue;
        add(frame.kind === 'base' ? base : animated, `${frame.section}_${frame.index}`, frame.variant);
    }
    const role = (section: SurfaceSection, index: number): SurfaceRoleFrames => {
        const variants = [...(base.get(`${section}_${index}`) ?? [])].sort(byVariant);
        return {
            index,
            variants,
            animatedVariants: [...(animated.get(`${section}_${index}`) ?? [])].sort(byVariant),
            frames: variants.map(variant => `tileset_${variant}_${section}_${index}`),
        };
    };
    const sectionSurvey = (section: SurfaceSection): SectionSurfaceFrames => {
        const solidMiddle = role(section, indices.solidMiddle);
        const openSouth = role(section, indices.openSouth);
        const openNorth = role(section, indices.openNorth);
        const animatedIndices = [...new Set([solidMiddle, openSouth, openNorth].filter(r => r.animatedVariants.length > 0).map(r => r.index))].sort(
            (a, b) => a - b,
        );
        return { section, solidMiddle, edges: { openSouth, openNorth }, animatedIndices };
    };
    return { wall: sectionSurvey('wall'), floor: sectionSurvey('floor') };
}
