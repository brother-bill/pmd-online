import { sheetTextureKey } from '../lib/dungeon/sheets/sheet-manifest';
import type { WeatherType } from '../lib/dungeon/turn-system/dungeon-turn.store';

/**
 * Which art each sky wears (design doc 17).
 *
 * `bg/` is a first-class sheet category (ticket A7): the backdrops are
 * addressed by their MANIFEST KEY and loaded through `SheetLoaderService`
 * like `icon/objects/beam`, so nothing here knows a filename, a frame count
 * or a slice width. A bg key carries its frame count as its suffix
 * (`Snow.16`, `Fog.1`) — the count the atlas JSON then declares for real.
 *
 * Rain is the exception doc 17 already called: `bg/` has no rain art at
 * all. It comes from the `particle/` prefix instead (`Rain.None`, a 5-frame
 * 16×16 cell that tiles), which is the doc's own fallback and keeps all
 * five original weathers visible. That prefix has its own loader, so it is
 * the one spec that still states a frame count.
 */

/** Which manifest an overlay's key belongs to — two prefixes, two loaders. */
export type WeatherOverlaySource = 'bg' | 'particle';

export interface WeatherOverlaySpec {
    source: WeatherOverlaySource;
    /** The manifest key: `bg/`'s `Snow.16` / `Fog.1`, or `particle/`'s `Rain.None`. */
    key: string;
    /**
     * `particle/` only: frames in the strip. A `bg/` sheet reads its count
     * out of `bg/manifest.json`, which is the whole point of A7 — a number
     * typed here would be a second claim about art nobody re-checks.
     */
    frames?: number;
    /** Frame-cycle rate for multi-frame strips (the dump carries no timing). */
    fps: number;
    /** Phaser blend mode: light effects SCREEN, weather that dims MULTIPLY. */
    blend: 'NORMAL' | 'SCREEN' | 'MULTIPLY' | 'ADD';
    /** tilePosition drift in px/sec — the "wind". Frozen by reduced motion. */
    scroll: { x: number; y: number };
    /** Optional wash over the art (0xRRGGBB). */
    tint?: number;
    /** Fog only: darken the screen edges on top of the overlay. */
    vignette?: boolean;
}

/**
 * One spec per weather. Alphas are NOT here — they are balance knobs
 * (`BALANCE.weatherOverlayAlpha`), because they are what decides whether
 * the floor is still readable through the weather.
 */
export const WEATHER_OVERLAYS: Record<WeatherType, WeatherOverlaySpec> = {
    // Heat haze rolling sideways over the floor, brightening what it covers.
    sunny: {
        source: 'bg',
        key: 'Heat_Wave.1',
        fps: 1,
        blend: 'SCREEN',
        scroll: { x: 14, y: 0 },
        tint: 0xffe9a8,
    },
    // No bg art exists — the particle sheet, tiled (doc 17 §"Assets").
    rain: {
        source: 'particle',
        key: 'Rain.None',
        frames: 5,
        fps: 14,
        blend: 'NORMAL',
        scroll: { x: -18, y: 90 },
    },
    sandstorm: {
        source: 'bg',
        key: 'Sandstorm.1',
        fps: 1,
        blend: 'NORMAL',
        scroll: { x: 120, y: 6 },
    },
    // Blizzard is the dense one; it drives almost straight down.
    hail: {
        source: 'bg',
        key: 'Blizzard.1',
        fps: 1,
        blend: 'SCREEN',
        scroll: { x: -20, y: 110 },
    },
    // The 16-frame strip: flakes that tumble as well as fall.
    snow: {
        source: 'bg',
        key: 'Snow.16',
        fps: 12,
        blend: 'SCREEN',
        scroll: { x: -8, y: 40 },
    },
    // Overcast: a cloud sheet drifting across, multiplied down over the floor.
    cloudy: {
        source: 'bg',
        key: 'Clouds_Overhead.1',
        fps: 1,
        blend: 'MULTIPLY',
        scroll: { x: 10, y: 4 },
        tint: 0xbfc6d4,
    },
    // Fog barely moves, and is the only sky that also eats the screen edges.
    fog: {
        source: 'bg',
        key: 'Fog.1',
        fps: 1,
        blend: 'NORMAL',
        scroll: { x: 6, y: 3 },
        vignette: true,
    },
};

/**
 * Texture key an overlay is registered under. A `bg/` sheet gets the sheet
 * loader's namespaced key (`sheet:bg:Fog.1`) like every other category; the
 * particle loader uses BARE keys and has since long before this feature.
 */
export function weatherTextureKey(spec: WeatherOverlaySpec): string {
    return spec.source === 'bg' ? sheetTextureKey('bg', spec.key) : spec.key;
}
