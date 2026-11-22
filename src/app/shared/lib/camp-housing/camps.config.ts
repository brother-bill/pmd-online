import { BALANCE } from '../../config/balance.config';
import type { ZoneSlug } from '../../config/zones/zone-registry.generated';

/**
 * Friend Areas: where a recruit lives (doc 65, owner 2026-10-26).
 *
 * NOT the base camps. A base camp is one of the seven grounds a player's own
 * base stands on (`CampId`, `terrain-registry.ts`); a Friend Area is one of
 * the 57 Rescue Team habitats below, bought for the Pokémon that live there
 * (`shared/config/maps/map-kinds.ts` names the kind of every map). The owner's
 * request called them "friend base camps", which is where the code's "camp"
 * for a Friend Area comes from (`camp.owned.<slug>`, `CampsService`,
 * `ZoneScene`'s camp mode); new code says friend area.
 *
 * "Base camps should be visitable, and pokemon you have should populate them.
 * But you need to buy the friend base camps. Your pokemon will ask you to get
 * them a habitat so you can use them (you can still recruit pokemon even if
 * you dont have their base camp, but they cant come along with you on
 * adventures until they have a place to live)."
 *
 * Which camp a species lives in is NOT decided here. That is
 * `friendAreaFor()` (`shared/config/zones/friend-area.ts`) over the Rescue Team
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
export type FriendAreaPriceTier = 'meadow' | 'wild' | 'remote' | 'legendary';

export const FRIEND_AREA_PRICE_TIER = {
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
} as const satisfies Partial<Record<ZoneSlug, FriendAreaPriceTier>>;

/** A habitat a Pokémon can live in: one of the 57 Rescue Team friend areas (never a base camp). */
export type FriendAreaSlug = keyof typeof FRIEND_AREA_PRICE_TIER;

/** Every habitat, in the zone registry's (Rescue Team's) order. */
export const FRIEND_AREA_SLUGS: readonly FriendAreaSlug[] = Object.keys(FRIEND_AREA_PRICE_TIER) as FriendAreaSlug[];

export function isFriendAreaSlug(value: string): value is FriendAreaSlug {
    return Object.prototype.hasOwnProperty.call(FRIEND_AREA_PRICE_TIER, value);
}

/** What a Friend Area costs at Sudowoodo's Wares, in carried Poké. */
export function friendAreaPrice(slug: FriendAreaSlug): number {
    return BALANCE.camps.price[FRIEND_AREA_PRICE_TIER[slug]];
}

/** The Friend Area's display name (`story.home.terrain.<slug>.name`, a key kept from when these were base grounds). */
export function friendAreaNameKey(slug: FriendAreaSlug): string {
    return `story.home.terrain.${slug}.name`;
}

/** How many `story.camp.talk.<n>` greetings a camp resident picks from. */
export const CAMP_TALK_LINES = 6;

/** How many `story.camp.chatter.<n>` lines camp residents say to each other. */
export const CAMP_CHATTER_LINES = 8;
