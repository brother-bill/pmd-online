/**
 * The structure standing on the base (design doc 33 §3, W5a).
 *
 * "House is a structure sprite placed on the terrain at an authored `house`
 * Stations point: the stone dome, the tree-hut, or the plain house, unlocked
 * by tier. Tier 0 keeps the tent on the same point."
 *
 * Three of the four are `objects/` sheets the dump already ships; the two
 * crops (the north map's stone dome and the guild tree-hut) are an OPERATOR
 * task — `crop-decor.py` on TownBase, doc 33 §4. So this table is written
 * against art that may not exist yet, and the rule for that is the one doc 30
 * §3 already sets for every optional sheet: **ask the live manifest, never
 * guess**. `sheetLoader.exists('objects', sheet)` is false for a key the CDN
 * does not carry, nothing is requested, no 404 is logged, and the base draws
 * the plain house instead of a hole. The day the operator uploads them the
 * rows light up with no code change.
 *
 * `art` is a display size, not the sheet's frame size — the same distinction
 * `furniture-draw.ts` makes and for the same reason: a frame size is a fact
 * about a PNG, and how big a house reads on a 24px camp is a decision.
 *
 * `footprint` is the other half of that distinction, and it matters more
 * here than anywhere in the furniture catalogue: a house is TALL, and most
 * of its art is roof. The art may overhang upward (that is what makes a tall
 * thing read as tall) and the footprint is what actually stands on the
 * ground — so the yard loses the cells the walls occupy and keeps the ones
 * the eaves hang over, which is how a real house sits in a real garden.
 */
import type { HomeStyleId } from './home-style.config';

/** Which structure is on the plot. Stored on `pmdHome.house`. */
export type HouseId = 'tent' | 'house' | 'dome' | 'hut';

export interface HouseDef {
    id: HouseId;
    /** `objects/manifest.json` key — never a URL, never a guess. */
    sheet: string;
    /** Display size in world px, drawn feet-anchored on the door point. */
    art: { w: number; h: number };
    /**
     * What stands on the ground, in yard CELLS, centred on the door. Its
     * bottom row is the doorway — the ground you walk in from — so only the
     * rows above it are refused to the yard.
     */
    footprint: { w: number; h: number };
    /** Lowest home tier that may stand this up (doc 22 §1.1's ladder). */
    minTier: number;
    /**
     * The interior skin a room in this structure draws when it has no
     * swatch of its own (`home-style.config.ts`, ticket #1583). Read off the
     * structure ON SCREEN, so a visitor sees the host's canvas or planks.
     */
    style: HomeStyleId;
    nameKey: string;
    /**
     * True when the art is not on the CDN yet and the row is therefore a
     * PROMISE rather than a choice. The picker hides these until the sheet
     * lands; nothing else in the game reads the flag.
     */
    awaitingArt?: boolean;
}

export const HOUSES: readonly HouseDef[] = [
    {
        id: 'tent',
        sheet: 'Tent.Flip',
        // The dump's 80² frame, drawn at its own size: a tent is small, and
        // this is the one structure a tier-0 campsite is allowed.
        art: { w: 80, h: 80 },
        // Canvas over three cells with a porch cell in front of it.
        footprint: { w: 3, h: 2 },
        minTier: 0,
        style: 'tent',
        nameKey: 'story.home.house.tent.name',
    },
    {
        id: 'house',
        sheet: 'House_Normal.None',
        art: { w: 112, h: 112 },
        // 112² of art, of which the lower 48px is wall and the rest is roof.
        footprint: { w: 5, h: 3 },
        minTier: 1,
        style: 'house',
        nameKey: 'story.home.house.house.name',
    },
    // ─── the two the operator still has to cut (doc 33 §4) ───
    {
        id: 'dome',
        sheet: 'House_Dome.None',
        art: { w: 112, h: 112 },
        footprint: { w: 5, h: 3 },
        minTier: 2,
        style: 'dome',
        nameKey: 'story.home.house.dome.name',
        awaitingArt: true,
    },
    {
        id: 'hut',
        sheet: 'House_Tree.None',
        art: { w: 128, h: 144 },
        // A tree hut is almost all canopy; the trunk is what you walk around.
        footprint: { w: 5, h: 3 },
        minTier: 3,
        style: 'hut',
        nameKey: 'story.home.house.hut.name',
        awaitingArt: true,
    },
] as const;

export const DEFAULT_HOUSE: HouseId = 'house';

export function getHouse(id: string | undefined): HouseDef | undefined {
    return HOUSES.find(house => house.id === id);
}

/**
 * Anything at all → a structure this build can draw. Unknown ids become the
 * plain house, which is the same rule `sanitizeTerrainId` follows: the value
 * picks a row out of this table and is never used to build a path.
 */
export function sanitizeHouseId(value: unknown): HouseId {
    return typeof value === 'string' && getHouse(value) ? (value as HouseId) : DEFAULT_HOUSE;
}

/**
 * What actually stands on the plot at this tier.
 *
 * Tier 0 is a tent whatever the save says — the campsite is a campsite — and
 * a structure the player has not reached the tier for degrades to the plain
 * house rather than refusing to draw. Both directions are clamps, not
 * refusals: a save that arrives from a later build naming `hut` at tier 1 is
 * a save we can still draw a house for.
 */
export function houseForTier(house: HouseId, tier: number): HouseDef {
    if (tier <= 0) return getHouse('tent')!;
    const def = getHouse(house) ?? getHouse(DEFAULT_HOUSE)!;
    if (def.id === 'tent' || def.minTier > tier) return getHouse(DEFAULT_HOUSE)!;
    return def;
}
