/**
 * The front door's assets (doc 40): the intro video and the painting both
 * the title screen and the main menu stand on.
 *
 * Sits beside `music-registry.ts` for the same reason that file exists — a
 * CDN path spelled twice is a path that will eventually be spelled two
 * different ways, and a wrong one here is a black screen rather than a
 * compile error.
 */

import { INTRO_BGM, musicTrackPath } from './music-registry';

/**
 * The intro film, under the CDN root (`assets.tahatime.com/video/…`), NOT
 * under `sound/` — it is not part of the soundtrack library.
 *
 * The contract, so the file and the code cannot drift (doc 40 §4):
 * 16:9, `TITLE_INTRO_SECONDS` long, **its own audio muxed in** (the intro song — the game
 * plays no separate BGM over it) and **subtitles burned into the picture**
 * (no sidecar track, no `<track>` element).
 *
 * It does not exist on the CDN until the owner uploads it, and the boot
 * chain is built so that this is an ordinary outcome: no video means the
 * title screen comes straight after the loading screen. See
 * `TitleVideoService.prepare()`.
 */
export const TITLE_INTRO_VIDEO = 'video/title-intro.mp4';

/**
 * The film's length and its song — a contract, not a tuning knob, which is
 * why they sit beside the video path and not in `balance.config.ts`.
 *
 * The film is cut from `scripts/title-capture/edit.json`, which is outside
 * the app and used to be free to disagree with it: on 2026-09-23 the edit
 * list swapped the song for another track and stretched the film to 44.5 s
 * while this file still said 19 s and `INTRO_BGM` still named the Blue
 * Rescue Team intro, and nothing went red. `title-intro-edit.spec.ts` now
 * reads that file and fails when its `duration` or `song.url` drifts from
 * these, so changing either is a deliberate edit in BOTH places.
 */
export const TITLE_INTRO_SECONDS = 19;

/** The intro song's path under the CDN root — `INTRO_BGM`, resolved the way MusicService resolves it. */
export function titleIntroSongPath(): string {
    return musicTrackPath(INTRO_BGM);
}

/**
 * The film's cache-busting version. The path above never changes, and the
 * CDN caches the mp4 at the edge with a day's max-age — so a REPLACED film
 * kept playing the old cut after the upload (2026-09-23: the second cut
 * sat behind a HIT of the first for hours) until someone purged the zone
 * by hand. The query string is part of Cloudflare's cache key, so bumping
 * this string is the purge: every client asks for a URL the edge has never
 * seen. Bump it whenever a new cut is uploaded; it is a date, not a hash,
 * because the film is not a build artifact and nothing here can hash it.
 * A second cut on the same day takes `.2`, `.3`, … — never tomorrow's date,
 * which the next day's cut would then reuse.
 */
export const TITLE_INTRO_VIDEO_VERSION = '2026-09-23.2';

/** The film's path with its version, the string the element is pointed at. */
export function titleIntroVideoPath(): string {
    return `${TITLE_INTRO_VIDEO}?v=${TITLE_INTRO_VIDEO_VERSION}`;
}

/**
 * The Phaser texture key for the main-menu painting.
 *
 * One key, loaded ONCE by the preloader, used by both the title screen and
 * the main menu. It used to be picked and loaded inside
 * `MainMenuScene.onPreload`, which meant the menu's first paint waited on a
 * cold CDN fetch every load — the loading screen is exactly the place where
 * waiting is free.
 */
export const MENU_BACKGROUND_KEY = 'menuBackground';

/** `feature/main-menu/1.png` … `6.png` on the CDN. */
export const MENU_BACKGROUND_COUNT = 6;

export type TitlePaintingSlot = 'menu' | 'title';

/**
 * Capture-only override installed by `scripts/phaser-parity/capture.mjs`.
 * Production never sets this object, so the live title still uses the
 * independent `Math.random` picks below.
 */
export interface TitleCapturePaintings {
    menu?: number;
    title?: number;
}

declare global {
    interface Window {
        __parityConfig?: { paintings?: TitleCapturePaintings };
    }
}

function capturePaintings(): TitleCapturePaintings | undefined {
    if (typeof window === 'undefined') return undefined;
    return window.__parityConfig?.paintings;
}

/** Read one explicitly pinned painting, if a parity capture supplied it. */
export function capturePaintingPath(slot: TitlePaintingSlot): string | undefined {
    const pick = capturePaintings()?.[slot];
    if (typeof pick !== 'number' || !Number.isInteger(pick) || pick < 1 || pick > MENU_BACKGROUND_COUNT) {
        return undefined;
    }
    return menuBackgroundPath(pick);
}

export function menuBackgroundPath(pick: number): string {
    return `feature/main-menu/${pick}.png`;
}

/**
 * Pick one of the paintings. `random` is injectable so a spec can pin it;
 * this is deliberately `Math.random` and not the seeded gameplay stream in
 * `shared/lib/dungeon/rng.ts` — a draw taken here would shift every
 * subsequent dungeon draw and break multiplayer determinism.
 */
export function pickMenuBackground(random: () => number = Math.random): string {
    const pick = Math.floor(random() * MENU_BACKGROUND_COUNT) + 1;
    return menuBackgroundPath(pick);
}

/**
 * The title screen's own painting. It used to stand on the menu's, and the
 * two screens back to back read as one picture that had lost its menu. So
 * the title draws a DIFFERENT one of the six — never the one the menu will
 * show next — picked the same way, with the same caveat about the RNG.
 */
export const TITLE_BACKGROUND_KEY = 'titleBackground';

export function pickTitleBackground(menuPath: string, random: () => number = Math.random): string {
    const taken = Number(/\/(\d+)\.png$/.exec(menuPath)?.[1] ?? 0);
    // Draw from the other five: an index into the list with `taken` removed.
    const slot = Math.floor(random() * (MENU_BACKGROUND_COUNT - 1)) + 1;
    const pick = slot >= taken && taken > 0 ? slot + 1 : slot;
    return menuBackgroundPath(pick);
}
