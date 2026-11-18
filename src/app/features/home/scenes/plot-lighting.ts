import { HERO_HOUSE_CODES } from '../../../shared/config/home/house-registry';
import type { HeroHouseId, HouseDef, HouseId, StarterTentId } from '../../../shared/config/home/house-registry';
import { STARTER_HOME_THEMES } from '../../../shared/config/home/starter-home.config';
import { isHomeZone } from '../../../shared/config/terrain-registry';
import type { HomeZoneId, TerrainDef, TerrainId } from '../../../shared/config/terrain-registry';
import { HOME_ZONE_ROWS } from '../../../shared/config/home-zone-rows';
import type { HomeZoneRow } from '../../../shared/config/home-zone-rows';
import { ZONE_REGISTRY } from '../../../shared/config/zones/zone-registry';
import { houseNightFrame } from '../lib/house-visual';
import type { ResolvedHouseVisual } from '../lib/house-visual';
import type { LightingProfile, LightingSprite, LightingTarget, WindowSeed } from '../../../shared/lib/lighting/lighting.types';
import type { DistrictDescriptor } from '../../../core/scenes/district-kit/district-descriptor';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../core/scenes/district-kit/district-plumbing';

interface TerrainLighting extends LightingProfile {
    readonly width: number;
    readonly height: number;
    readonly openings: readonly WindowSeed[];
    readonly aboveOpenings?: readonly WindowSeed[];
}

/** A home zone is sized to its map's native px and lights nothing of its own:
 * the painting is a landscape, and the house is drawn separately. Derived
 * from the zone's row, so a batch registering a home adds nothing here.
 */
function homeZoneLighting(row: HomeZoneRow): TerrainLighting {
    return { width: row.width, height: row.height, openings: [], pools: [], buildingShadows: [] };
}

/** Inspected against the CDN paintings, 2026-10-03. These are landscapes,
 * not the separately drawn house. Even the cave mouth is not a lit doorway.
 * All seven camps use the shared local-clock cycle, including cavestop; the
 * home zones (one row each in `home-zones/`) light nothing of their own
 * either.
 */
export const PLOT_LIGHTING: Readonly<Record<TerrainId, TerrainLighting>> = {
    ...(Object.fromEntries(
        HOME_ZONE_ROWS.map(row => [row.id, homeZoneLighting(row)]),
    ) as Record<HomeZoneId, TerrainLighting>),
    forest: { width: 504, height: 552, openings: [], pools: [], buildingShadows: [] }, // Trees and clearing.
    cliff: { width: 792, height: 528, openings: [], pools: [], buildingShadows: [] }, // Fences and escarpment.
    cavestop: { width: 456, height: 456, openings: [], pools: [], buildingShadows: [] }, // Rock and grass.
    snow: { width: 600, height: 648, openings: [], aboveOpenings: [], pools: [], buildingShadows: [] }, // Upper ice pillars too.
    canyon: { width: 1152, height: 624, openings: [], pools: [], buildingShadows: [] }, // River, bridge, cliffs.
    spring: { width: 600, height: 600, openings: [], pools: [], buildingShadows: [] }, // Authored luminous spring is scenery.
    garden: { width: 408, height: 672, openings: [], pools: [], buildingShadows: [] }, // Flowers, stump and light shaft.
};

/** Preserve loader identity and let the shared district own native home ambience. */
export function litPlotDescriptor(terrain: TerrainDef): DistrictDescriptor {
    const zone = isHomeZone(terrain.id) ? ZONE_REGISTRY.find(row => row.slug === terrain.id) : undefined;
    return {
        ...terrain.descriptor,
        lighting: PLOT_LIGHTING[terrain.id],
        ...(zone ? { ambience: {
            slug: zone.slug,
            sidecarUrl: `zone-ambience/${zone.slug}.json`,
            biome: zone,
        } } : {}),
    };
}

interface StructureLighting {
    readonly width: number;
    readonly height: number;
    /** Native sheet pixels, never map coordinates or scaled display pixels. */
    readonly openings: readonly WindowSeed[];
    /** The shared emitter follows the structure's door anchor (the door point). */
    readonly doorPool: boolean;
}

/**
 * The sixteen starter tents (ticket #1583, part 4) are the tent in a starter's
 * colours: the same 80² canvas, so the tent's answer holds for each — no
 * window, no lit doorway. Their art is not cut yet; whoever lands a sheet
 * with a real opening in it adds that row's seeds here.
 */
const STARTER_TENT: StructureLighting = { width: 80, height: 80, openings: [], doorPool: false };
const STARTER_TENT_LIGHTING = Object.fromEntries(
    STARTER_HOME_THEMES.map(theme => [`tent_${theme}`, STARTER_TENT]),
) as Record<StarterTentId, StructureLighting>;

/**
 * The sixteen hero houses (#2474) are authored sheets on the plain V2
 * house's grid, so `plotStructureTarget` never gives them window seeds (those
 * address the legacy painting's pixels): a painted night pair carries its own
 * openings, and day only gets the door pool at the shared door anchor.
 */
const HERO_HOUSE: StructureLighting = { width: 112, height: 112, openings: [], doorPool: true };
const HERO_HOUSE_LIGHTING = Object.fromEntries(
    STARTER_HOME_THEMES.map(theme => [`h1s${HERO_HOUSE_CODES[theme]}`, HERO_HOUSE]),
) as Record<HeroHouseId, StructureLighting>;

export const HOUSE_LIGHTING: Readonly<Record<HouseId, StructureLighting>> = {
    // The tent's bright fabric is not a dark window/door. No invented emission.
    tent: { width: 80, height: 80, openings: [], doorPool: false },
    house: {
        width: 112, height: 112,
        openings: [
            { x: 26, y: 81, opening: { x: 22, y: 75, width: 12, height: 14 } },
            { x: 85, y: 81, opening: { x: 78, y: 74, width: 13, height: 15 } },
            { x: 55, y: 94, opening: { x: 42, y: 86, width: 27, height: 21 } },
        ],
        doorPool: true,
    },
    // Read off the sheets published 2026-11-18. The dome's doorway is open
    // and dark (px 58-76), so it glows like the plain house's. Its round
    // window is four panes and the hut's door is shut, so neither is seeded;
    // both keep the door pool, which stands on the door point, under their
    // drawn doorways (`HouseDef.doorX`).
    dome: {
        width: 112, height: 112,
        openings: [{ x: 67, y: 90, opening: { x: 57, y: 77, width: 21, height: 26 } }],
        doorPool: true,
    },
    hut: { width: 112, height: 112, openings: [], doorPool: true },
    ...STARTER_TENT_LIGHTING,
    ...HERO_HOUSE_LIGHTING,
};

/** The caller passes the actual houseForTier selection and the actual sprite.
 * Single-frame paintings use their base frame only when it really is the
 * complete painting: window masks address source pixels, and the shared
 * renderer deliberately rejects atlas-frame emission. An authored sheet
 * (`house.visual`) animates its door and flicker by frame name, so it is
 * never forced to `__BASE`.
 *
 * The lighting an authored house gets turns on its NIGHT sheet (the no-pool
 * rule), and the three cases are distinct:
 *  - a confirmed night pair (`night.visual.night`, from `confirmHouseVisual`,
 *    loaded as `night.texture`): its painted night replaces the generated
 *    bake, and it carries its own lit openings, so it gets neither the
 *    window seeds nor the door pool;
 *  - day only (no night entry, a malformed one, a failed load, a night atlas
 *    missing a cell): the ordinary generated dusk grade and the door pool,
 *    which follows the structure's door anchor rather than any painting's
 *    pixels — but never the window seeds, which address the legacy painting;
 *  - no authored sheet at all (`drawableHouse` already resolved a missing
 *    day sheet to `visual.legacy`): the legacy painting's seeds and pool,
 *    exactly as before the redraw.
 */
export function plotStructureTarget(
    house: HouseDef, sprite: LightingSprite, night?: { visual: ResolvedHouseVisual; texture: string },
): LightingTarget {
    const profile = HOUSE_LIGHTING[house.id];
    const source = sprite.texture.source[0];
    const wholePainting = !house.visual && source?.width === profile.width && source.height === profile.height;
    if (wholePainting) sprite.setFrame('__BASE');
    const visual = house.visual && night?.visual.night && night.visual.day === house.sheet ? night.visual : undefined;
    return {
        sprite, kind: 'surface',
        windows: wholePainting ? profile.openings : [],
        emissionDepth: sprite.depth,
        emissive: house.visual ? !visual && profile.doorPool : wholePainting && profile.doorPool,
        lightDepth: DISTRICT_LIGHTING_DEPTHS.groundLight,
        projectedShadow: true,
        ...(visual && night ? { authoredNight: {
            texture: night.texture,
            frameFor: (dayFrame: string) => houseNightFrame(visual, dayFrame),
        } } : {}),
    };
}
