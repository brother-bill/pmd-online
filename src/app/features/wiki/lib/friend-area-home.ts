/**
 * A Pokémon's Friend Area in the wiki's words (#6139 asked where to buy one;
 * `wiki-friend-areas.content.ts` explains the rule, this answers it per
 * Pokémon). Read twice: on each row of the "Where Pokémon live" index
 * (`spawn-index.ts`, a lazy chunk, so none of this joins the reader's) and on
 * each static species page (`scripts/site-pages/pages/pokemon/`).
 *
 * Every fact is the game's own: the area is `habitatOf` (the camp the save
 * houses the species in, over `friendAreaFor`), its name the zone registry's
 * row and its price `friendAreaPrice`, what Sudowoodo's Wares charges.
 * `spawn-index.spec.ts` holds each row to `friendAreaFor`.
 */
import { ZONE_REGISTRY } from '../../../shared/config/zones/zone-registry.generated';
import { habitatOf } from '../../../shared/lib/camp-housing/camp-housing';
import { FRIEND_AREA_SLUGS, friendAreaPrice, type FriendAreaSlug } from '../../../shared/lib/camp-housing/camps.config';
import { commas } from './wiki-words';

/** The wiki's Friend Areas section, as the reader links it. */
export const FRIEND_AREAS_READER_HREF = '/wiki#friend-areas';

/** The same section as a static page. */
export const FRIEND_AREAS_PAGE_PATH = '/wiki/friend-areas/';

/** Each Friend Area's name, as the zone registry spells it (`Mt. Deepgreen`). */
export const FRIEND_AREA_NAMES: Readonly<Record<FriendAreaSlug, string>> = Object.fromEntries(
    FRIEND_AREA_SLUGS.map(slug => [slug, ZONE_REGISTRY.find(zone => zone.slug === slug)?.name ?? slug]),
) as Record<FriendAreaSlug, string>;

/** Where a Pokémon lives once recruited, and what that home costs. */
export interface FriendAreaHome {
    readonly slug: FriendAreaSlug;
    /** The zone registry's name for it. */
    readonly name: string;
    /** Its price at Sudowoodo's Wares, in carried Poké. */
    readonly price: number;
}

export function friendAreaHome(species: string): FriendAreaHome {
    const slug = habitatOf(species);
    return { slug, name: FRIEND_AREA_NAMES[slug], price: friendAreaPrice(slug) };
}

/** `2,000 Poké`. */
export function friendAreaPriceText(home: FriendAreaHome): string {
    return `${commas(home.price)} Poké`;
}

/** Said beside the area only where the page already says the Pokémon is a starter. */
export const STARTER_HOUSED_NOTE = 'As your hero or your Partner it is always housed, whether or not you own its Friend Area.';
