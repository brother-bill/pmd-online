/**
 * Which liquid (or hole) a floor's secondary terrain is (doc 30 §1.3).
 *
 * The generator only ever emits ONE secondary terrain type per floor
 * (`TerrainType.TERRAIN_SECONDARY`), and what that terrain *means* belongs
 * to the TILESET, as in Explorers of Sky, where it is a column of the
 * tileset table (the generator's `SECONDARY_TERRAIN_TYPES`). The tileset is
 * also what the player sees, so the rule reads the art: a pool drawn as
 * water is water, lava is lava, and only a black void or open sky is a
 * chasm.
 *
 * Until 2026-12-19 this was derived from the dungeon's theme tags (fire →
 * lava, sky or space → chasm, else water). Tags cannot tell a lake from a
 * drop, and 19 dungeons drew one thing and played as another: the sky and
 * space rows' ponds were chasms nobody but a flier could cross, two hot
 * springs burned, and three black voids could be swum (Discord report
 * 2026-12-12; `docs/audit/probe-secondary-terrain-art.mjs` holds the
 * audit and the list). The two tables below are every lava and every void
 * tileset on the CDN's dungeon list, read by eye from the contact sheet
 * that probe draws; every other tileset is water.
 */

import type { SecondaryTerrainKind, TerrainTraversal } from '../lib/turn-system/terrain-traversal';
import { burnsOnTile, canEnterTile } from '../lib/turn-system/terrain-traversal';

/** PMD default: a tileset in neither table, or a floor with no tileset (a debug floor). */
export const DEFAULT_SECONDARY_TERRAIN: SecondaryTerrainKind = 'water';

/**
 * Tilesets whose secondary art is a hole: a black void, or the sky seen
 * through a gap in the walkway (Sky Tower, under its clouds). Fliers and
 * Ghost types only.
 */
export const CHASM_TILESETS: ReadonlySet<string> = new Set([
    'ChasmCave1',
    'ChasmCave2',
    'MysteryJungle2',
    'SkyTower',
    'SpacialRift1',
    'SpacialRift2',
    'TheNightmare',
]);

/** Tilesets whose secondary art is lava. Fire types walk it; other crossers burn. */
export const LAVA_TILESETS: ReadonlySet<string> = new Set([
    'DarkCrater',
    'DeepDarkCrater',
    'MagmaCavern2',
    'MagmaCavern3',
    'MtBlaze',
]);

/**
 * What a floor's secondary tiles are, from the tileset the floor wears:
 * the run's `floorTileset` (a deeper section's own tileset included), never
 * a stand-in worn because the real one failed to load, so every client of
 * a party reads the same kind.
 */
export function secondaryTerrainFor(tileset: string | null | undefined): SecondaryTerrainKind {
    if (!tileset) return DEFAULT_SECONDARY_TERRAIN;
    if (LAVA_TILESETS.has(tileset)) return 'lava';
    if (CHASM_TILESETS.has(tileset)) return 'chasm';
    return DEFAULT_SECONDARY_TERRAIN;
}

/**
 * Tilesets drawn with their secondary layer still: the CDN atlas's
 * animation frames for the secondary edges do not match the base tiles.
 * Moonlit Courtyard's frames carry a green grass bank where its lawn is
 * blue, so every pool flashed a green ring around it (Discord 2026-12-12,
 * "water and ground tiles do not match"). Every one of its edge frames
 * repaints all of the base tile's ground pixels; no other tileset's frames
 * repaint more than half, and those are lava and poison palettes the
 * floor shares (`docs/audit/probe-secondary-terrain-art.mjs --anim`).
 * The whole layer stays still rather than only the edges, so the middle of
 * a pool never shimmers against a frozen rim.
 */
export const STILL_SECONDARY_TILESETS: ReadonlySet<string> = new Set(['MoonlitCourtyard']);

/**
 * May a wild Pokémon with this traversal be PLACED on a secondary tile?
 *
 * Stricter than `canEnterTile`, and deliberately so. Walking across lava is
 * something a Flying type may choose to do and pay a burn for; *living*
 * there is not, so a spawn tile additionally requires that standing on it
 * is harmless. That collapses to the PMD rule set the feature asks for:
 * water holds Water/airborne/Ghost, lava holds Fire and nothing else
 * (every other crosser burns), and a chasm holds whatever flies over it
 * and every Ghost type (owner 2026-12-20, #7048 (c)).
 */
export function canSpawnOnSecondary(
    traversal: TerrainTraversal,
    kind: SecondaryTerrainKind,
): boolean {
    return canEnterTile(1, traversal, kind) && !burnsOnTile(1, traversal, kind);
}
