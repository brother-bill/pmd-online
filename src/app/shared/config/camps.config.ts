import { BALANCE } from './balance.config';
import type { ZoneSlug } from './zone-registry.generated';

/**
 * Friend Areas as base camps (doc 65, owner 2026-10-26).
 *
 * "Base camps should be visitable, and pokemon you have should populate them.
 * But you need to buy the friend base camps. Your pokemon will ask you to get
 * them a habitat so you can use them (you can still recruit pokemon even if
 * you dont have their base camp, but they cant come along with you on
 * adventures until they have a place to live)."
 *
 * Which camp a species lives in is NOT decided here. That is
 * `friendAreaFor()` (`shared/lib/zone/friend-area.ts`) over the Rescue Team
 * table in `friend-areas.config.ts`: the 386 originals by hand, every later
 * species through its evolution line and then its primary type. This file
 * only says what each of those 57 habitats costs.
 *
 * Price tiers, cheapest first (the numbers are `BALANCE.camps.price`):
 *
 * - `meadow` — the plains, ponds and woods most early recruits come from.
 *   Priced under the cabin deed, so the first one is a run or two away.
 * - `wild` — mountains, caves, beaches, the volcano foot and the open sea:
 *   the mid-game recruits.
 * - `remote` — the few habitats whose residents are rare (Dratini's lake,
 *   the dragons' cave, the Unown chambers, the fossil sea floor).
 * - `legendary` — a camp for one or three legendaries. Dear on purpose: it
 *   is the trophy shelf, and nobody needs it to field a starter.
 *
 * Nothing is cheaper for owning more: a camp's price is the camp's, so the
 * shop can say it once and a player can plan for it.
 */
export type CampPriceTier = 'meadow' | 'wild' | 'remote' | 'legendary';

export const CAMP_PRICE_TIER = {
    // Plains
    'beau-plains': 'meadow',
    'sky-blue-plains': 'meadow',
    'sacred-field': 'legendary',
    safari: 'meadow',
    'wild-plains': 'meadow',
    // Badlands
    'ravaged-field': 'wild',
    'magnetic-quarry': 'wild',
    'thunder-meadow': 'meadow',
    // Ponds
    'turtleshell-pond': 'meadow',
    'tadpole-pond': 'meadow',
    // Forests
    'healing-forest': 'legendary',
    'mushroom-forest': 'meadow',
    'transform-forest': 'wild',
    'secretive-forest': 'meadow',
    jungle: 'meadow',
    'mist-rise-forest': 'meadow',
    'flyaway-forest': 'meadow',
    'overgrown-forest': 'meadow',
    'energetic-forest': 'meadow',
    // Volcanoes
    'scorched-plains': 'wild',
    crater: 'wild',
    'volcanic-pit': 'legendary',
    // Relics
    'ancient-ruins': 'remote',
    'aged-chamber-an': 'remote',
    'aged-chamber-o': 'remote',
    // Desert, lakes and river
    'furnace-desert': 'wild',
    'waterfall-lake': 'wild',
    'mystic-lake': 'remote',
    'rub-a-dub-river': 'meadow',
    // Mountains
    'mt-deepgreen': 'wild',
    'mt-cleft': 'wild',
    'mt-moonview': 'remote',
    'mt-discipline': 'wild',
    'darkness-ridge': 'wild',
    'rainbow-peak': 'legendary',
    // Marsh
    'peanut-swamp': 'meadow',
    'poison-swamp': 'wild',
    // Caves
    'echo-cave': 'wild',
    'dragon-cave': 'remote',
    'boulder-cave': 'wild',
    'cryptic-cave': 'legendary',
    // Ruins
    'decrepit-lab': 'wild',
    'power-plant': 'wild',
    // Beach and glacier
    'shallow-beach': 'meadow',
    'ice-floe-beach': 'wild',
    'frigid-cavern': 'wild',
    // Isles
    'legendary-island': 'legendary',
    'southern-island': 'legendary',
    'final-island': 'legendary',
    'enclosed-island': 'legendary',
    // Seas and sky
    'treasure-sea': 'wild',
    'deep-sea-floor': 'remote',
    'seafloor-cave': 'legendary',
    'bountiful-sea': 'wild',
    'serene-sea': 'wild',
    'deep-sea-current': 'legendary',
    'stratos-lookout': 'legendary',
} as const satisfies Partial<Record<ZoneSlug, CampPriceTier>>;

/** A habitat a Pokémon can live in: one of the 57 Rescue Team friend areas. */
export type CampSlug = keyof typeof CAMP_PRICE_TIER;

/** Every habitat, in the zone registry's (Rescue Team's) order. */
export const CAMP_SLUGS: readonly CampSlug[] = Object.keys(CAMP_PRICE_TIER) as CampSlug[];

export function isCampSlug(value: string): value is CampSlug {
    return Object.prototype.hasOwnProperty.call(CAMP_PRICE_TIER, value);
}

/**
 * Habitats with a painting on the CDN but no walkable map yet
 * (`public/maps/zone-<slug>.json`). They can be bought — owning one houses its
 * Pokémon, which is what the purchase is for — but not walked into until the
 * map is authored; the Friend Areas list says so. `camps.config.spec.ts`
 * fails when a map lands and this set still names it, or the reverse.
 */
export const CAMPS_WITHOUT_MAP: ReadonlySet<CampSlug> = new Set<CampSlug>([
    'tadpole-pond',
    'volcanic-pit',
    'mystic-lake',
    'rainbow-peak',
    'stratos-lookout',
]);

/** Can the player walk into this camp? */
export function campVisitable(slug: CampSlug): boolean {
    return !CAMPS_WITHOUT_MAP.has(slug);
}

/** What a camp costs at Sudowoodo's Wares, in carried Poké. */
export function campPrice(slug: CampSlug): number {
    return BALANCE.camps.price[CAMP_PRICE_TIER[slug]];
}

/** The camp's display name (`story.home.terrain.<slug>.name`, written for every friend area). */
export function campNameKey(slug: CampSlug): string {
    return `story.home.terrain.${slug}.name`;
}

/** How many `story.camp.talk.<n>` greetings a camp resident picks from. */
export const CAMP_TALK_LINES = 6;

/** How many `story.camp.chatter.<n>` lines camp residents say to each other. */
export const CAMP_CHATTER_LINES = 8;
