/**
 * The few Friend Area words the finder's template says itself: the links, the
 * price and the starter's note. Kept apart from `friend-area-home.ts`, which
 * imports `habitatOf` and the zone registry, so the reader's chunk (the
 * finder component) imports only these and the rest stays in the index's
 * lazy chunk (`spawn-index.service.ts`).
 */
import { commas } from './wiki-words';

/** The wiki's Friend Areas section, as the reader links it. */
export const FRIEND_AREAS_READER_HREF = '/wiki#friend-areas';

/** The same section as a static page. */
export const FRIEND_AREAS_PAGE_PATH = '/wiki/friend-areas/';

/** `2,000 Poké`. */
export function friendAreaPriceText(home: { readonly price: number }): string {
    return `${commas(home.price)} Poké`;
}

/** Said beside the area only where the page already says the Pokémon is a starter. */
export const STARTER_HOUSED_NOTE = 'As your hero or your Partner it is always housed, whether or not you own its Friend Area.';
