import { STORY_LIGHT_TINTS } from '../../story/scenes/story-staging';
import type { RainProfile, ScreenVelocity } from '../../../shared/lib/weather/rain-field';

/**
 * How Movement 3's two weathers look over the square (doc 68 §2.5 A2-3a,
 * owner R16 point 37: "the town is hazy, would be nice if we had cloud
 * silhouettes or rain particles. It's talking about rain in these scenes
 * and I don't see any."). `square-weather-look.ts` draws it.
 *
 * - **Rain** is the dungeon's drop field (`RainField`) with a heavier
 *   profile, drawn in CANVAS px through one `Graphics` at `1 / zoom`, so a
 *   streak is the same size on screen at every camera zoom. Under it an
 *   overcast, cool tint.
 * - **Heat** is the harsh white haze (`STORY_LIGHT_TINTS.heat`) with
 *   clouds drawn in code: dark shade drifting over the ground, and a pale
 *   silhouette of each cloud above it, offset toward the sun and moving a
 *   little faster than the ground (parallax), so it reads as high.
 *
 * Every number here is presentation; none of it touches the game.
 */

/** One flat wash over the view, bottom first. */
export interface WeatherTint {
    color: number;
    alpha: number;
}

export interface SquareRainLook {
    tints: readonly WeatherTint[];
    /** A middle-depth drop's fall, canvas px per second at `pixelScale` 2 (the dungeon's). */
    velocity: ScreenVelocity;
    /**
     * Canvas px per art px for a canvas this many px tall, never below 2:
     * a 1080-tall canvas draws 3-px streaks, a 2160-tall one 6-px streaks.
     */
    canvasPxPerPixelScale: number;
    /** The whole layer's opacity over each drop's own. */
    alpha: number;
    profile: RainProfile;
}

export interface SquareCloudLook {
    /** Clouds on the loop of sky over the view (it wraps a little past each edge). */
    count: number;
    /** A cloud's width in world px, smallest → largest; its height is a share of that. */
    width: readonly [number, number];
    heightShare: number;
    /** How the clouds move across the map, world px per second. */
    drift: ScreenVelocity;
    /** The cloud's shadow on the ground. */
    shade: WeatherTint;
    /** The cloud itself, high up: where it is drawn from its shadow (world px), and its parallax. */
    silhouette: WeatherTint & { offset: { x: number; y: number }; parallax: number };
}

export interface SquareHeatLook {
    tints: readonly WeatherTint[];
    clouds: SquareCloudLook;
}

export const SQUARE_WEATHER_LOOK: { rain: SquareRainLook; heat: SquareHeatLook } = {
    rain: {
        // Overcast and cool: a slate wash, and a little blue light off the wet.
        tints: [
            { color: 0x1e2c48, alpha: 0.24 },
            { color: 0x7fa2d6, alpha: 0.08 },
        ],
        // Driven sideways ("a sea's worth, sideways"): steeper than the dungeon's slant.
        velocity: { x: 150, y: 560 },
        canvasPxPerPixelScale: 360,
        alpha: 0.9,
        // Heavier than the dungeon's (density 0.6, 140 drops): the line says a downpour.
        // A 1920x1080 canvas gets 290 streaks; 4K stops at the cap.
        profile: {
            density: 1.4,
            maxDrops: 320,
            length: [10, 22],
            speed: [0.75, 1.3],
            alpha: [0.45, 0.95],
            fallSeconds: [0.3, 0.75],
            thickness: 1,
            color: 0xdce8ff,
            splashChance: 0.4,
            splashMs: 320,
            splashRadius: 4,
            // The nearest fifth slide past a touch faster than the cobbles; the rest keep to them.
            nearLayer: { share: 0.2, parallax: 1.1 },
            // Only the sheet's density and length: under reduced motion it never falls (a still sheet).
            reducedMotion: { densityScale: 0.6, speedScale: 1, lengthScale: 0.8 },
        },
    },
    heat: {
        // The same haze the square wore before the clouds, and the story's heat light.
        tints: STORY_LIGHT_TINTS.heat,
        clouds: {
            count: 7,
            width: [130, 230],
            heightShare: 0.55,
            drift: { x: 7, y: 2.5 },
            shade: { color: 0x1c1a30, alpha: 0.26 },
            // The sun is high in the south-east, so a cloud is up and left of its shadow.
            silhouette: { color: 0xffffff, alpha: 0.3, offset: { x: -40, y: -70 }, parallax: 1.2 },
        },
    },
};
