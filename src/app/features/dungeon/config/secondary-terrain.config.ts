/**
 * Which liquid (or hole) a dungeon's secondary terrain is — doc 30 §1.3.
 *
 * The generator only ever emits ONE secondary terrain type per floor
 * (`TerrainType.TERRAIN_SECONDARY`); what that terrain *means* is a
 * per-dungeon property, exactly as in EoS where it is a column of the
 * tileset table. Doc 02's tileset families already imply the answer, so
 * this derives from `themeTags` rather than adding a field every one of the
 * 104 registry rows would have to carry:
 *
 * - `fire`  → **lava**. Magma Cavern, Deep Dark Crater, Steam Cave. Fire
 *   types walk it; everyone else who can cross it gets burned.
 * - `sky` / `space` → **chasm**. There is no floor to flood on a tower or
 *   a rift — the gap in the walkway is a drop, and only fliers and Ghost
 *   types cross it.
 * - everything else → **water**, the PMD default. Caves have underground
 *   rivers, forests have streams; a Water-type leader gets shortcuts.
 *
 * Order matters where a dungeon carries more than one tag: Sky Tower is
 * `['sky']` but Mt. Blaze is `['fire','mountain']`, so fire is tested first
 * — a volcano with a sky tag is still lava, never a chasm.
 */

import type { ThemeTag } from '../../../shared/config/dungeon-registry';
import type {
    SecondaryTerrainKind,
    TerrainTraversal,
} from '../lib/turn-system/terrain-traversal';
import { burnsOnTile, canEnterTile } from '../lib/turn-system/terrain-traversal';

/** PMD default when a dungeon carries no terrain-bearing theme tag. */
export const DEFAULT_SECONDARY_TERRAIN: SecondaryTerrainKind = 'water';

export function secondaryTerrainFor(
    themeTags: readonly ThemeTag[] | undefined,
): SecondaryTerrainKind {
    if (!themeTags) return DEFAULT_SECONDARY_TERRAIN;
    if (themeTags.includes('fire')) return 'lava';
    if (themeTags.includes('sky') || themeTags.includes('space')) return 'chasm';
    return DEFAULT_SECONDARY_TERRAIN;
}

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
