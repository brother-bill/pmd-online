import { BALANCE } from './balance.config';
import { DUNGEON_REGISTRY } from './dungeon-registry';

/**
 * Wallpapers and floors (design doc 22 §5.3).
 *
 * Every one of the 104 dungeon atlases carries a complete `wall` and
 * `floor` autotile set, so a wallpaper is nothing but `{ tileset, variant }`
 * for the `wall` section and a floor the same for `floor` — the interior
 * re-skins through the 47-rule autotiler at load. **Two themes per atlas at
 * zero art cost**, sold at the Wares counter as swatches.
 *
 * The gate is the fiction doing the work for free: a theme unlocks when you
 * have CLEARED the dungeon it comes from — "you can only decorate with a
 * place you remember" — so the catalogue grows with the map instead of
 * dumping 208 rows on a player who has seen one forest.
 *
 * Swatches are NOT part of the daily rotation. Like the mega counter, the
 * whole owned catalogue is always available: a decorating decision should
 * never be a week's wait on a dice roll.
 */

export type SwatchSection = 'wall' | 'floor';

/** What a room stores for its wallpaper/floor choice (doc 22 §4 `Room`). */
export interface SwatchRef {
    tileset: string;
    variant: string;
}

export interface SwatchDef {
    /** ItemDef id: `swatch_<wall|floor>_<tileset lowercased>`. */
    id: string;
    section: SwatchSection;
    tileset: string;
    variant: string;
    /** Dungeon whose clear unlocks this theme for purchase. */
    dungeonId: string;
    /** Dungeon display name — the theme's name is the place's name. */
    themeName: string;
}

/** Variant '0' is every atlas's authored default (DungeonDataManager). */
const DEFAULT_VARIANT = '0';

const SECTION_TEXTURE: Record<SwatchSection, string> = {
    wall: 'Bow_Pink.None',
    floor: 'Bow_Silver.None',
};

/** Bag icon for a swatch — one existing CDN item sprite per section. */
export function swatchTexture(section: SwatchSection): string {
    return SECTION_TEXTURE[section];
}

function build(): SwatchDef[] {
    const out: SwatchDef[] = [];
    const seen = new Set<string>();
    // Several dungeons share an atlas; the EARLIEST one owns the unlock, so
    // a theme is never gated behind a later clear than it needs to be.
    for (const dungeon of DUNGEON_REGISTRY) {
        if (seen.has(dungeon.tileset)) continue;
        seen.add(dungeon.tileset);
        for (const section of ['wall', 'floor'] as const) {
            out.push({
                id: `swatch_${section}_${dungeon.tileset.toLowerCase()}`,
                section,
                tileset: dungeon.tileset,
                variant: DEFAULT_VARIANT,
                dungeonId: dungeon.id,
                themeName: dungeon.displayName,
            });
        }
    }
    return out;
}

export const SWATCH_REGISTRY: Record<string, SwatchDef> = Object.fromEntries(
    build().map(s => [s.id, s]),
);

export const SWATCH_LIST: readonly SwatchDef[] = Object.values(SWATCH_REGISTRY);

export function getSwatchDef(id: string): SwatchDef | undefined {
    return SWATCH_REGISTRY[id];
}

/** Price is flat per swatch — a wallpaper and a floor cost the same. */
export function swatchPrice(): { buy: number; sell: number } {
    return { buy: BALANCE.wallpaperPrice, sell: BALANCE.swatchSellPrice };
}

/**
 * The swatches a save may buy: those whose dungeon has been cleared
 * (doc 22 §5.3). Pure over the cleared set, so two players who cleared the
 * same dungeons see the same catalogue.
 */
export function unlockedSwatches(cleared: ReadonlySet<string>): SwatchDef[] {
    return SWATCH_LIST.filter(s => cleared.has(s.dungeonId));
}

/** The `{ tileset, variant }` a swatch writes onto a room. */
export function swatchRef(def: SwatchDef): SwatchRef {
    return { tileset: def.tileset, variant: def.variant };
}
