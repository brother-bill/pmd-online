import type { WeatherType } from '../lib/dungeon/turn-system/dungeon-turn.store';

/**
 * Which art each sky wears (design doc 17).
 *
 * The `bg/` prefix has **no manifest** on the CDN (checked 2026-09-14:
 * `bg/manifest.json` 404s while every PNG doc 17 lists is a 200), so unlike
 * `icon/objects/beam` these are addressed by their documented filename,
 * `<Name>.<frames>.png` — and the frame count is READ OFF THAT NAME rather
 * than typed next to it, which is the one number a re-cut sheet would
 * change. The strips stack horizontally (`Snow.16` is 512×32 = 16 × 32²,
 * `Distortion.11` 352×32), so the slice width is the image width over
 * `frames` and is measured at load time, never hard-coded here.
 *
 * Rain is the exception doc 17 already called: `bg/` has no rain art at
 * all. It comes from the `particle/` prefix instead (`Rain.None`, a 5-frame
 * 16×16 cell that tiles), which is the doc's own fallback and keeps all
 * five original weathers visible.
 */

/** Where an overlay's texture comes from — the two prefixes differ in how
 *  they are loaded (a bare PNG we slice ourselves vs. an atlas + JSON). */
export type WeatherOverlaySource = 'bg' | 'particle';

export interface WeatherOverlaySpec {
    source: WeatherOverlaySource;
    /** `bg`: file base name, no suffix. `particle`: the full manifest key. */
    name: string;
    /** Frames in the strip, as the filename declares. 1 = a still image. */
    frames: number;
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
        name: 'Heat_Wave',
        frames: 1,
        fps: 1,
        blend: 'SCREEN',
        scroll: { x: 14, y: 0 },
        tint: 0xffe9a8,
    },
    // No bg art exists — the particle sheet, tiled (doc 17 §"Assets").
    rain: {
        source: 'particle',
        name: 'Rain.None',
        frames: 5,
        fps: 14,
        blend: 'NORMAL',
        scroll: { x: -18, y: 90 },
    },
    sandstorm: {
        source: 'bg',
        name: 'Sandstorm',
        frames: 1,
        fps: 1,
        blend: 'NORMAL',
        scroll: { x: 120, y: 6 },
    },
    // Blizzard is the dense one; it drives almost straight down.
    hail: {
        source: 'bg',
        name: 'Blizzard',
        frames: 1,
        fps: 1,
        blend: 'SCREEN',
        scroll: { x: -20, y: 110 },
    },
    // The 16-frame strip: flakes that tumble as well as fall.
    snow: {
        source: 'bg',
        name: 'Snow',
        frames: 16,
        fps: 12,
        blend: 'SCREEN',
        scroll: { x: -8, y: 40 },
    },
    // Overcast: a cloud sheet drifting across, multiplied down over the floor.
    cloudy: {
        source: 'bg',
        name: 'Clouds_Overhead',
        frames: 1,
        fps: 1,
        blend: 'MULTIPLY',
        scroll: { x: 10, y: 4 },
        tint: 0xbfc6d4,
    },
    // Fog barely moves, and is the only sky that also eats the screen edges.
    fog: {
        source: 'bg',
        name: 'Fog',
        frames: 1,
        fps: 1,
        blend: 'NORMAL',
        scroll: { x: 6, y: 3 },
        vignette: true,
    },
};

/** The `bg/<Name>.<frames>.png` / `particle/<key>` file this spec names. */
export function weatherOverlayFile(spec: WeatherOverlaySpec): string {
    return spec.source === 'bg'
        ? `bg/${spec.name}.${spec.frames}.png`
        : `particle/${spec.name}.png`;
}

/**
 * Texture key an overlay is registered under. Namespaced like the sheet
 * loader's keys: `bg/` PNGs are loaded by hand here and must not collide
 * with anything `objects/` already put in the registry under a bare name.
 */
export function weatherTextureKey(spec: WeatherOverlaySpec): string {
    return spec.source === 'bg' ? `bg:${spec.name}.${spec.frames}` : spec.name;
}
