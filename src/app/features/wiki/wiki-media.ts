/**
 * The wiki's pictures: stills and short loops shot from the game itself by
 * `scripts/wiki-media/capture.mjs` (its README says how to remake them),
 * never drawn by hand. They ship with the site from `public/wiki-media/`,
 * so a page shows them the moment it deploys, and nothing waits on a CDN
 * upload. No service-worker group lists them: a reader fetches a picture
 * when it scrolls into view (`loading="lazy"`) and the boot never does.
 *
 * Each row is one named moment. A `loop` has two files: the still
 * (`<id>.webp`, also its poster) and the animated WebP (`<id>.loop.webp`).
 * A page shows the loop only to a reader whose device says
 * `prefers-reduced-motion: no-preference`, and the still to everyone else;
 * animated WebP plays in every browser the game supports, Safari on iOS 14
 * and later included, with no script. `wiki-media.spec.ts` holds every row
 * to its files: present, this size, under the byte cap, and a loop that is
 * animated.
 *
 * The alt text is a key in every language pack (`story.wiki.media.*`), so
 * the Journal reads it in the player's language; the public pages are in
 * English and read the English row.
 */

/** The shots `capture.mjs` takes (its `SHOTS`, in `scripts/wiki-media/shots.mjs`). */
export type WikiMediaId =
    | 'dungeon-stairs'
    | 'dungeon-attack'
    | 'dungeon-level-up'
    | 'dungeon-bag'
    | 'dungeon-shop'
    | 'town-shop'
    | 'play-together'
    | 'square-players'
    | 'base-camp'
    | 'home-room';

export interface WikiMedia {
    id: WikiMediaId;
    /** A still, or a still plus a short loop. */
    kind: 'still' | 'loop';
    /** The files' size in px. Every capture is the same 960x540 page. */
    width: number;
    height: number;
    /** The alt text's key in the language packs. */
    altKey: string;
}

/** Every file stays under this, a still or a loop. */
export const WIKI_MEDIA_MAX_BYTES = 400 * 1024;

/** At most this many pictures: the capture renders in software, and a run should stay short. */
export const WIKI_MEDIA_MAX = 12;

/** Where the files are served from: `public/wiki-media/`, shipped with the site. */
export const WIKI_MEDIA_PATH = '/wiki-media';

const still = (id: WikiMediaId, altKey: string): WikiMedia => ({ id, kind: 'still', width: 960, height: 540, altKey });
const loop = (id: WikiMediaId, altKey: string): WikiMedia => ({ id, kind: 'loop', width: 960, height: 540, altKey });

export const WIKI_MEDIA: Readonly<Record<WikiMediaId, WikiMedia>> = {
    'dungeon-stairs': loop('dungeon-stairs', 'story.wiki.media.dungeon_stairs'),
    'dungeon-attack': loop('dungeon-attack', 'story.wiki.media.dungeon_attack'),
    'dungeon-level-up': still('dungeon-level-up', 'story.wiki.media.dungeon_level_up'),
    'dungeon-bag': still('dungeon-bag', 'story.wiki.media.dungeon_bag'),
    'dungeon-shop': still('dungeon-shop', 'story.wiki.media.dungeon_shop'),
    'town-shop': still('town-shop', 'story.wiki.media.town_shop'),
    'play-together': still('play-together', 'story.wiki.media.play_together'),
    'square-players': still('square-players', 'story.wiki.media.square_players'),
    'base-camp': still('base-camp', 'story.wiki.media.base_camp'),
    'home-room': still('home-room', 'story.wiki.media.home_room'),
};

/** The still: the picture itself, or a loop's poster. */
export function wikiMediaStill(media: Pick<WikiMedia, 'id'>): string {
    return `${WIKI_MEDIA_PATH}/${media.id}.webp`;
}

/** A loop's animated file; null for a still. */
export function wikiMediaLoop(media: Pick<WikiMedia, 'id' | 'kind'>): string | null {
    return media.kind === 'loop' ? `${WIKI_MEDIA_PATH}/${media.id}.loop.webp` : null;
}

/** The media query a loop plays under: everyone else gets the still. */
export const WIKI_MEDIA_MOTION_QUERY = '(prefers-reduced-motion: no-preference)';
