import { sheetTextureKey } from '../../../shared/lib/rendering/sheet-manifest';
import type { WeatherType } from '../lib/turn-system/dungeon-turn.store';

/**
 * What each sky looks like (design doc 17).
 *
 * Six skies wear `bg/` art. `bg/` is a first-class sheet category (ticket
 * A7): the backdrops are addressed by their MANIFEST KEY and loaded through
 * `SheetLoaderService` like `icon/objects/beam`, so nothing here knows a
 * filename, a frame count or a slice width. A bg key carries its frame count
 * as its suffix (`Snow.16`, `Fog.1`), and the atlas JSON then declares that
 * count for real.
 *
 * Rain is drawn, not tiled (2026-11-10). `bg/` has no rain art, and the
 * stand-in, `particle/Rain.None`, is ONE drop's landing: a streak and then
 * four frames of splash in a 16×16 cell. Tiled over the screen, that showed
 * as a wallpaper of synchronized splashes (owner report, Back Lanes 2F). The
 * layer's old scroll sign also sent it upward. Each drop is now its own
 * streak in a `RainField` (`lib/dungeon/weather/rain-field.ts`), drawn with
 * one `Graphics` object, with nothing to fetch.
 */

/**
 * On-screen velocity in canvas px per second, `+x` right and `+y` DOWN,
 * as the player sees it. For a tiled sky it is the drift of the art. For
 * rain it is the fall of a drop at middle depth.
 */
export interface ScreenVelocity {
    x: number;
    y: number;
}

interface OverlayBase {
    /** Phaser blend mode: light effects SCREEN, weather that dims MULTIPLY. */
    blend: 'NORMAL' | 'SCREEN' | 'MULTIPLY' | 'ADD';
    /** Which way, and how fast, the weather moves on screen. */
    velocity: ScreenVelocity;
    /** Optional wash over the art (0xRRGGBB). */
    tint?: number;
}

/** A sky tiled from a `bg/` sheet and scrolled under the camera. */
export interface SheetWeatherSpec extends OverlayBase {
    source: 'bg';
    /** The manifest key, e.g. `Snow.16` / `Fog.1`. */
    key: string;
    /** Frame-cycle rate for multi-frame strips (the dump carries no timing). */
    fps: number;
    /** Fog only: darken the screen edges on top of the overlay. */
    vignette?: boolean;
    /**
     * Canvas px per art px, when a sheet must tile bigger than the overlays'
     * one scale (`WEATHER_PIXEL_SCALE`, 2). A small cell at 2 repeats so
     * often that it reads as wallpaper.
     */
    pixelScale?: number;
}

/**
 * Rain as a field of single drops. Lengths are in ART px, the same unit a
 * `bg/` sheet's pixels are in, so a streak is drawn at the overlays' one
 * pixel scale and never looks finer or coarser than the snow beside it.
 */
export interface RainProfile {
    /** Drops per 10,000 canvas px² of screen. The field scales to the canvas. */
    density: number;
    /** Hard cap on drops, whatever the screen size: the cost bound on a big canvas. */
    maxDrops: number;
    /** Streak length, far drop → near drop (art px). */
    length: readonly [number, number];
    /** Fall speed as a multiple of `velocity`, far → near. This is the parallax. */
    speed: readonly [number, number];
    /** Per-drop opacity, far → near (times the layer's `weatherOverlayAlpha`). */
    alpha: readonly [number, number];
    /** How long a drop falls before it lands, in seconds. */
    fallSeconds: readonly [number, number];
    /** Streak width (art px). */
    thickness: number;
    color: number;
    /** Share of landings that leave a ring. A few, not every drop. */
    splashChance: number;
    splashMs: number;
    /** A ring's final half-width (art px). Rings are drawn flat (half height). */
    splashRadius: number;
    /**
     * `prefers-reduced-motion`: the same rain, calmer. Fewer drops falling
     * slower, shorter streaks, no splashes. The rain does not freeze,
     * because a still sheet of streaks over the floor reads as scratches,
     * not weather.
     */
    reducedMotion: {
        densityScale: number;
        speedScale: number;
        lengthScale: number;
    };
}

/** A sky drawn by the layer itself; rain is the one today. */
export interface RainWeatherSpec extends OverlayBase {
    source: 'procedural';
    key: 'rain';
    rain: RainProfile;
}

export type WeatherOverlaySpec = SheetWeatherSpec | RainWeatherSpec;

/**
 * One spec per weather. Alphas are NOT here: they are balance knobs
 * (`BALANCE.weatherOverlayAlpha`), because they decide whether the floor is
 * still readable through the weather.
 *
 * Every `velocity` was checked against its art on 2026-11-10 (the PR has
 * the notes): a streaked sheet moves ALONG its streaks, and a strip that
 * already animates its own fall (`Snow.16`) gets only a breath of wind on
 * top.
 */
export const WEATHER_OVERLAYS: Record<WeatherType, WeatherOverlaySpec> = {
    // Heat haze rolling sideways over the floor, brightening what it covers.
    sunny: {
        source: 'bg',
        key: 'Heat_Wave.1',
        fps: 1,
        blend: 'SCREEN',
        velocity: { x: 14, y: 0 },
        tint: 0xffe9a8,
    },
    // Drawn drops, slightly wind-blown to the right. See `RainProfile`.
    rain: {
        source: 'procedural',
        key: 'rain',
        blend: 'NORMAL',
        velocity: { x: 70, y: 520 },
        rain: {
            density: 0.6,
            maxDrops: 140,
            length: [9, 18],
            speed: [0.7, 1.2],
            alpha: [0.5, 1],
            fallSeconds: [0.35, 0.8],
            thickness: 1,
            color: 0xe4eeff,
            splashChance: 0.25,
            splashMs: 260,
            splashRadius: 3,
            reducedMotion: { densityScale: 0.4, speedScale: 0.35, lengthScale: 0.6 },
        },
    },
    // A wash of sand blown left to right.
    sandstorm: {
        source: 'bg',
        key: 'Sandstorm.1',
        fps: 1,
        blend: 'NORMAL',
        velocity: { x: 120, y: 6 },
    },
    // Blizzard.1's streaks lean like `/`, about 30° off the horizontal, so
    // the sheet is driven down and to the LEFT along them. Driven straight
    // down, it read as a grid of dashes sliding sideways past their own slant.
    // The cell is only 24 art px, so at the overlays' scale it repeated every
    // 48 canvas px, a fine wallpaper of streaks. At 4 it repeats every 96.
    hail: {
        source: 'bg',
        key: 'Blizzard.1',
        fps: 1,
        blend: 'SCREEN',
        velocity: { x: -120, y: 70 },
        pixelScale: 4,
    },
    // The 16-frame strip already carries its flakes down 2 art px a frame,
    // swaying as they go (48 canvas px/s at 12 fps), so the scroll is only
    // wind. Before 2026-11-10 the sheet climbed against the flakes' own
    // fall, so the snow hung in the air and shimmered.
    snow: {
        source: 'bg',
        key: 'Snow.16',
        fps: 12,
        blend: 'SCREEN',
        velocity: { x: -6, y: 10 },
    },
    // Overcast: a cloud sheet drifting across, multiplied down over the floor.
    cloudy: {
        source: 'bg',
        key: 'Clouds_Overhead.1',
        fps: 1,
        blend: 'MULTIPLY',
        velocity: { x: 10, y: 4 },
        tint: 0xbfc6d4,
    },
    // Fog barely moves, and is the only sky that also eats the screen edges.
    fog: {
        source: 'bg',
        key: 'Fog.1',
        fps: 1,
        blend: 'NORMAL',
        velocity: { x: 6, y: 3 },
        vignette: true,
    },
};

/**
 * Texture key a `bg/` overlay is registered under: the sheet loader's
 * namespaced key (`sheet:bg:Fog.1`), like every other category.
 */
export function weatherTextureKey(spec: SheetWeatherSpec): string {
    return sheetTextureKey('bg', spec.key);
}

/**
 * The display-list name of a sky's layer. A TileSprite's own texture key is
 * a UUID and rain has no texture at all, so the scene census
 * (`__pmdTestApi.sceneSprites('weather:')`) finds every layer by this name.
 */
export function weatherLayerName(spec: WeatherOverlaySpec): string {
    return spec.source === 'bg' ? `weather:${weatherTextureKey(spec)}` : `weather:${spec.key}`;
}
