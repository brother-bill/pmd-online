/**
 * The front door's assets (doc 40): the intro video, the title screen's
 * looping video and its poster, and the painting the main menu stands on.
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
 *
 * Since 2026-10-27 the key itself carries the version
 * (`TITLE_INTRO_VIDEO_VERSION`; `title-registry.spec.ts` holds the two
 * together): a new cut is uploaded BESIDE the old one, so the upload changes
 * nothing for the build that is live, and the deploy is the switch. The `?v=`
 * query stays; it is harmless and keeps one path shape.
 */
export const TITLE_INTRO_VIDEO = 'video/title-intro-2026-10-27.1.mp4';

/**
 * The film's length and its song — a contract, not a tuning knob, which is
 * why they sit beside the video path and not in `balance.config.ts`.
 *
 * The film is rendered by `scripts/title-film` (cut `TITLE_FILM_CUT` in its
 * `film.json`), which is outside the app and used to be free to disagree
 * with it: on 2026-09-23 the edit list swapped the song for another track
 * and stretched the film to 44.5 s while this file still said 19 s and
 * `INTRO_BGM` still named the Blue Rescue Team intro, and nothing went red.
 * `title-intro-edit.spec.ts` reads that cut and fails when its `duration`
 * or `song.url` drifts from these, so changing either is a deliberate edit
 * in BOTH places.
 *
 * Still 19 with the Rescue Team DX intro (2026-10-27): DX plays the Blue
 * Rescue Team intro beat for beat (every beat, the 8.11 downbeat, the 15.84
 * chord and the 17.25 release within 9 ms), and its file's extra 2.1 s is
 * the last chord's reverb, −52 dB under the music by 19.0 — so the edit
 * keeps its timings and the film keeps its length.
 */
export const TITLE_INTRO_SECONDS = 19;

/**
 * The `film.json` cuts that ARE the shipped intro and title loop, both on
 * square v5 with the game's own light map: the intro (2026-10-24) is the
 * 2026-10-03 final's edit over the v5 town through one day, clear day to
 * night, handing over to the title loop (2026-10-23, re-rendered 2026-10-24
 * with a smooth lamp glow and a soft flicker) on the loop's own clock; both
 * re-encoded sharper on 2026-10-25 inside 5.0 MB each (film.json: two-pass,
 * one keyframe per title loop). 2026-10-27: the Rescue Team DX songs — the
 * intro re-mixed with the DX intro, the title loop re-rendered to the DX
 * title song's length (`TITLE_SCREEN_LOOP_FRAMES`).
 */
export const TITLE_FILM_CUT = 'v-town-v5';
export const TITLE_SCREEN_FILM_CUT = 'v-town-v5-title';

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
export const TITLE_INTRO_VIDEO_VERSION = '2026-10-27.1';

/** The film's path with its version, the string the element is pointed at. */
export function titleIntroVideoPath(): string {
    return `${TITLE_INTRO_VIDEO}?v=${TITLE_INTRO_VIDEO_VERSION}`;
}

/**
 * The title screen's picture (doc 40 §4, 2026-10-03): the Square at night,
 * the wordmark over it, a crowd going about its evening — a SEAMLESS LOOP of
 * exactly `TITLE_SCREEN_LOOP_FRAMES` at 60 fps (the title song's own length),
 * H.264 with NO audio track: the song is `TITLE_BGM`, played and looped by
 * MusicService the way it always was, so the screen keeps the game's own
 * music level and loop point.
 *
 * Nothing waits on it. The poster (its first frame, a ~250 KB JPEG) is what
 * the preloader loads and what the screen shows at once; the video streams
 * in behind and fades over the poster when it is actually playing. A slow
 * connection, a refused codec or reduced motion leaves the poster up — the
 * same picture, still.
 *
 * Text the player reads is NOT in the picture: the prompt depends on the
 * player's input device, and the byline and footer are drawn in code too.
 * Same cache-busting rule as the intro: bump the version with every upload,
 * and (since 2026-10-27) name the new keys after it, beside the old ones.
 */
export const TITLE_SCREEN_VIDEO = 'video/title-screen-2026-10-27.1.mp4';
export const TITLE_SCREEN_POSTER = 'video/title-screen-2026-10-27.1.jpg';
export const TITLE_SCREEN_VIDEO_VERSION = '2026-10-27.1';
export const TITLE_SCREEN_POSTER_KEY = 'titleScreenPoster';

/**
 * The title loop's length in 60 fps frames: `TITLE_BGM`'s, so the picture
 * and the song (which MusicService loops whole) come round together. The DX
 * title song decodes to 34.4816 s, so 2069 frames (34.4833 s; Blue Rescue
 * Team's 30.981 s was 1859). `title-intro-edit.spec.ts` holds film.json's
 * `TITLE_SCREEN_FILM_CUT` duration to it.
 */
export const TITLE_SCREEN_LOOP_FRAMES = 2069;

export function titleScreenVideoPath(): string {
    return `${TITLE_SCREEN_VIDEO}?v=${TITLE_SCREEN_VIDEO_VERSION}`;
}

export function titleScreenPosterPath(): string {
    return `${TITLE_SCREEN_POSTER}?v=${TITLE_SCREEN_VIDEO_VERSION}`;
}

/**
 * The boot wordmark (doc 40 §1.1, 2026-10-13): the film's PMD Online mark on
 * its own, transparent, for the loading screen. Cut from the film's logo
 * render by `scripts/export-boot-wordmark.sh`, at 1x and 2x of its drawn
 * width; `feature/` is the hand-managed CDN prefix, uploaded by the owner.
 * The loading screen survives a miss (the splash's inline copy, `index.html`,
 * the 1x size as WebP, stands in, and with neither it prints `title.game`),
 * but `scripts/validate-boot-assets.ts` fails CI on one: both 404'd on
 * every load from 2026-10-13, and only the console said so until 2026-10-28.
 *
 * Same cache-busting rule as the films: bump the version with every upload.
 */
export const BOOT_WORDMARK = 'feature/ui/wordmark.png';
export const BOOT_WORDMARK_2X = 'feature/ui/wordmark@2x.png';
export const BOOT_WORDMARK_VERSION = '2026-10-13.1';
/** The CDN copy, loaded by BootScene. */
export const BOOT_WORDMARK_KEY = 'bootWordmark';
/** The splash's inline copy, lifted off its already-decoded `<img>`. */
export const BOOT_WORDMARK_INLINE_KEY = 'bootWordmarkInline';

/**
 * Where the mark sits, in design px (1920×1080, x centred). `index.html`'s
 * splash places its copy at the same numbers, so the hand-over from the DOM
 * to the canvas is one picture; `index.html`'s spec holds the two together.
 * 560 wide is the 1x file's width; 1370:1081 is the mark's own aspect.
 */
export const BOOT_WORDMARK_WIDTH = 560;
export const BOOT_WORDMARK_Y = 420;
/** The loading screen's night blue, behind the splash's stage and the canvas alike. */
export const BOOT_BACKGROUND = '#0b0d1c';
/**
 * The soft light behind the mark: radius in design px, same centre, and the
 * gradient's stops — the canvas's `createRadialGradient` and the splash's
 * CSS `radial-gradient` both take exactly these.
 */
export const BOOT_GLOW_RADIUS = 600;
/** The glow's canvas texture (drawn by the preloader, 1200×1200: ~5.5 MB resident until released). */
export const BOOT_GLOW_KEY = 'bootGlow';
export const BOOT_GLOW_STOPS: readonly (readonly [number, string])[] = [
    [0, 'rgba(64, 58, 128, 0.55)'],
    [0.55, 'rgba(64, 58, 128, 0.18)'],
    [1, 'rgba(64, 58, 128, 0)'],
];

/**
 * Which file a screen this dense wants: the 2x one once a design px covers
 * more than one device px. `devicePixels` is device px per design px — the
 * canvas's render scale, or `devicePixelRatio` × the FIT scale before the
 * canvas has measured itself. The 1.05 keeps a window a few px over 1080p on
 * the small file.
 */
export function bootWordmarkPath(devicePixels: number): string {
    const file = devicePixels > 1.05 ? BOOT_WORDMARK_2X : BOOT_WORDMARK;
    return `${file}?v=${BOOT_WORDMARK_VERSION}`;
}

/** The subset of the Network Information API this reads (Chromium only; absent elsewhere). */
interface NetworkHints {
    saveData?: boolean;
    effectiveType?: string;
}

/**
 * Whether to skip the intro film outright: the player asked the browser to
 * save data, or the browser measures a 2G-class link — where a 4.7 MB film
 * would hold the loading screen for its whole cap and then not play anyway.
 * Browsers without the API (Safari, Firefox) report nothing and keep the
 * film; the loading screen's cap still bounds them.
 */
export function shouldSkipIntroForNetwork(
    connection: NetworkHints | undefined = (globalThis.navigator as Navigator & { connection?: NetworkHints } | undefined)?.connection,
): boolean {
    if (!connection) return false;
    if (connection.saveData) return true;
    return connection.effectiveType === 'slow-2g' || connection.effectiveType === '2g';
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
