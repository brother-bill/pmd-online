import type { CampBiome, CampBiomePool, CampBiomeRiver } from './camp-biome.config';
import type { CampSeason } from '../../../shared/config/week-season';
import { CAMP_3D } from './camp-3d.config';
import { fbm } from '../view-3d/camp/camp-noise';

/**
 * A camp laid out by hand from the nature pack's pieces (owner 2026-12-25:
 * "have an editor I can preview/edit around with"). The camp editor
 * (`tools/camp-editor`, on the owner's computer) and the game read the same
 * document, so what was laid out is what is drawn.
 *
 * Every place is in painting px, as every other camp point, and may lie past
 * the painting's edge. Pure data: no three.js.
 */
export interface CampLayoutPiece {
    /** The pack model. */
    readonly m: string;
    readonly x: number;
    readonly y: number;
    /** Degrees about up. */
    readonly r?: number;
    /** Times the pack's own size, 1 world unit a meter. */
    readonly s: number;
    /** World units over (or under) the ground it stands on. */
    readonly up?: number;
    /** Degrees it leans toward the camera (+) or away. */
    readonly lean?: number;
    /** Its height over its width. */
    readonly tall?: number;
}

/** A hill (or a hollow, `h` below 0) added to the ground: whole within `flat` of its radius `r`, gone at `r`. */
export interface CampLayoutHill {
    readonly x: number;
    readonly y: number;
    readonly r: number;
    readonly h: number;
    readonly flat?: number;
    /** Its depth over its width: an ellipse along x when under 1. */
    readonly deep?: number;
    /** `h` is the height the ground comes to here, not what is added to it. */
    readonly level?: boolean;
}

/** Running water along a line: each point's px, its width and the height of its surface; a steep stretch is a fall. No `h` lies in the river's bed, just under its banks. */
export interface CampLayoutStream {
    readonly points: readonly { readonly x: number; readonly y: number; readonly h?: number; readonly w: number }[];
}

export interface CampLayout {
    readonly pieces: readonly CampLayoutPiece[];
    readonly hills?: readonly CampLayoutHill[];
    readonly streams?: readonly CampLayoutStream[];
    /** The camp keeps its own ground, wood and landmarks; the pieces only join them. */
    readonly keep?: boolean;
    readonly pools?: readonly CampBiomePool[];
    /** The bed a stream runs in, cut into the ground. */
    readonly river?: CampBiomeRiver;
    /** Discs of foam where a fall lands: px, and the water's height. */
    readonly foam?: readonly { readonly x: number; readonly y: number; readonly h: number; readonly r: number }[];
    /** The outline of every piece a walker bumps into, px (x, y, x, y, …): worked out from the models by `tools/bake-camps.mjs`. */
    readonly solids?: readonly (readonly number[])[];
    readonly decks?: readonly CampLayoutDeck[];
}

/** A bridge's deck: its box, px, and how high its planks stand over the bridge's own foot, evenly along the way over. */
export interface CampLayoutDeck {
    /** The bridge, an index into `pieces`. */
    readonly piece: number;
    readonly along: 'x' | 'y';
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
    /** Half the model's narrow side, its own units. */
    readonly half: number;
    readonly tops: readonly number[];
}

/** What a piece is, by the pack's own name: how it moves, and what a season does to it. */
export type LayoutKind = 'tree' | 'pine' | 'bush' | 'plant' | 'bloom' | 'grass' | 'rock' | 'wood' | 'glow';

export function layoutKind(model: string): LayoutKind {
    if (/glow|crystal/.test(model)) return 'glow';
    if (/tree-pine/.test(model)) return 'pine';
    if (/tree-dead|snag|stump|log|root|fence|sign|bridge|twigs|branch/.test(model)) return 'wood';
    if (/tree|sapling|bamboo/.test(model)) return 'tree';
    if (/bush/.test(model)) return 'bush';
    if (/flower|lily|petals/.test(model)) return 'bloom';
    if (/grass|clover/.test(model)) return 'grass';
    if (/fern|plant|ivy|reeds|cattail|mushroom/.test(model)) return 'plant';
    return 'rock';
}

/** Gone under the snow. */
export function hiddenIn(kind: LayoutKind, season: CampSeason | null): boolean {
    return season === 'winter' && (kind === 'bloom' || kind === 'grass');
}

/** What a layout makes of the ground's height at a world point. */
export function layoutShape(hills: readonly CampLayoutHill[]): ((x: number, z: number, ground: number) => number) | undefined {
    if (hills.length === 0) return undefined;
    const k = CAMP_3D.worldPerPx;
    const rows = hills.map(({ x, y, r, h, flat = 0.3, deep = 1, level = false }) => ({ x: x * k, z: y * k, r: r * k, h, flat, deep, level }));
    return (x, z, ground) => {
        let height = ground;
        for (const hill of rows) {
            const dx = (x - hill.x) / hill.r;
            const dz = (z - hill.z) / (hill.r * hill.deep);
            const far = Math.hypot(dx, dz);
            if (far >= 1.2) continue;
            const t = Math.max(0, Math.min(1, (far * (1 + 0.16 * fbm(x * 0.45 + 7, z * 0.45, 2)) - hill.flat) / (1 - hill.flat)));
            const share = 1 - t * t * (3 - 2 * t);
            height += (hill.level ? hill.h - height : hill.h) * share;
        }
        return height;
    };
}

/** `biome` with the layout's ground and pools in place of the camp's own. */
export function layoutBiome(biome: CampBiome, layout: CampLayout): CampBiome {
    if (layout.keep) return biome;
    return { ...biome, world: { ...biome.world, hasPond: false, pools: layout.pools ?? [], river: layout.river, shape: layoutShape(layout.hills ?? []) } };
}

/** The ground under a piece's foot, world units: the lowest under it, so it never floats on a slope. */
export function layoutFoot(piece: CampLayoutPiece, half: number, heightAt: (x: number, z: number) => number): number {
    const x = piece.x * CAMP_3D.worldPerPx;
    const z = piece.y * CAMP_3D.worldPerPx;
    const reach = half * piece.s * 0.5;
    return Math.min(...[[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]].map(([dx, dz]) => heightAt(x + dx, z + dz)));
}

/** The planks' height at a painting point, world units; null off every bridge. */
export function deckAt(layout: CampLayout, heightAt: (x: number, z: number) => number): (px: number, py: number) => number | null {
    const decks = (layout.decks ?? []).map(deck => ({ ...deck, foot: layoutFoot(layout.pieces[deck.piece], deck.half, heightAt) + (layout.pieces[deck.piece].up ?? 0) }));
    return (px, py) => {
        for (const { along, x, y, w, h, tops, foot } of decks) {
            if (px < x || px > x + w || py < y || py > y + h) continue;
            const at = (along === 'x' ? (px - x) / w : (py - y) / h) * (tops.length - 1);
            const from = Math.min(tops.length - 2, Math.floor(at));
            return foot + tops[from] + (tops[from + 1] - tops[from]) * (at - from);
        }
        return null;
    };
}
