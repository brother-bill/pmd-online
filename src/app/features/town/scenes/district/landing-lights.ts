import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { guildLampLayout, type GuildLampLayout, type GuildLampSpot } from './guild-grounds-lamps';

/**
 * What lights the Landing at night, as data: the one table to move when the
 * map's picture changes. `LandingNight` draws it.
 *
 * The lantern wall is the one light that is not a row here: it is a feature
 * with a place of its own (`LANTERN_WALL_POINT`), and hands the night its
 * lights itself. So do the festival's lanterns while they are on the water.
 *
 * Phaser-free: `landing-lights.spec.ts` floods the map with it.
 */

/** A street lamp of the Landing: the square's own post (`GUILD_LAMP_SHEETS`), so the town has one lamp. */
export interface LandingLampSpot extends GuildLampSpot {
    /** It hangs over the sea: its light runs down the water from this row. */
    readonly shineY?: number;
    /** The map is solid under its foot already: it adds no collider. */
    readonly onSolid?: true;
}

/** A pool of moonlight on the sea. They overlap, so together they are one soft band and no spot. */
export interface LandingMoonlight extends MapPoint {
    readonly id: string;
    readonly radius: number;
    /** Its share of the moon's strength: the band is brightest in its middle. */
    readonly share: number;
}

export interface LandingLights {
    readonly lamps: readonly LandingLampSpot[];
    readonly moonlight: readonly LandingMoonlight[];
}

/** A light's shine on the sea: over the night, under what gives the light. */
export const LANDING_SHINE_DEPTH = DISTRICT_LIGHTING_DEPTHS.emissive - 0.1;

export const LANDING_LIGHTS: LandingLights = {
    lamps: [
        // The road down from the square, on its east side.
        { id: 'landing-road', x: 292, y: 170, hang: 'left' },
        // Where the road opens: on the old assembly square, which the map keeps solid.
        { id: 'landing-camp-west', x: 180, y: 220, hang: 'right' },
        // The east road's corner, against the hedge.
        { id: 'landing-camp-east', x: 412, y: 300, hang: 'left' },
        // The pier's two outer posts, past the boards a player walks, each lantern out over the water.
        { id: 'landing-pier-west', x: 227, y: 470, hang: 'left', shineY: 470, onSolid: true },
        { id: 'landing-pier-east', x: 277, y: 470, hang: 'right', shineY: 470, onSolid: true },
    ],
    moonlight: [
        { id: 'moon-1', x: 326, y: 504, radius: 64, share: 0.4 },
        { id: 'moon-2', x: 362, y: 512, radius: 66, share: 0.7 },
        { id: 'moon-3', x: 400, y: 508, radius: 66, share: 0.7 },
        { id: 'moon-4', x: 434, y: 514, radius: 62, share: 0.4 },
        { id: 'moon-5', x: 80, y: 512, radius: 62, share: 0.35 },
    ],
};

export interface LandingLampLayout extends GuildLampLayout {
    readonly spot: LandingLampSpot;
}

/** What the lamps add to the map's colliders. */
export const landingLampSolids = (lamps: readonly LandingLampLayout[]): MapRect[] => lamps.filter(lamp => !lamp.spot.onSolid).map(lamp => lamp.solid);

export const LANDING_LAMP_LAYOUTS: readonly LandingLampLayout[] = LANDING_LIGHTS.lamps.map(spot => ({ ...guildLampLayout(spot), spot }));
