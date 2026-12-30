import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import type { LampLightDef } from '../../../../shared/lib/lighting/lamp-lights';
import { LANDING_OBJECTS, type LandingObject } from './landing-art.generated';
import type { SeaStreak } from './landing-water';

/**
 * What lights the Landing at night, as data. `LandingNight` draws it.
 *
 * The posts are the map's own art (`landing-art.generated.ts`), so a lamp's
 * light is read off its post: moving the post moves the light. The lantern
 * wall is a feature with a place of its own (`LANTERN_WALL_POINT`) and hands
 * the night its lights itself; so do the festival's lanterns while they are
 * on the water.
 *
 * Phaser-free.
 */

/** A light's shine on the sea: over the night, under what gives the light. */
export const LANDING_SHINE_DEPTH = DISTRICT_LIGHTING_DEPTHS.emissive - 0.1;

/** Where the flame is on each post's picture. */
const FLAME: Readonly<Record<string, MapPoint>> = {
    'lamp-left': { x: 0, y: 20 },
    'lamp-right': { x: 20, y: 20 },
    'spring-lantern': { x: 8, y: 13 },
};

export interface LandingLamp {
    readonly object: LandingObject;
    readonly light: LampLightDef;
    /** A street lamp of the pier, or the stone lantern by the spring. */
    readonly kind: 'post' | 'stone';
}

export const LANDING_LAMPS: readonly LandingLamp[] = LANDING_OBJECTS.flatMap(object => {
    const flame = FLAME[object.art];
    if (!flame) return [];
    return [{
        object,
        kind: object.kind === 'lantern' ? 'stone' as const : 'post' as const,
        light: {
            id: `landing-${object.id}`,
            x: object.x + 10,
            y: object.footY,
            light: { x: object.x + flame.x, y: object.y + flame.y },
        },
    }];
});

/** Manaphy's spring glows a little too. */
export const LANDING_SPRING_LIGHT: MapPoint = { x: 792, y: 348 };

/**
 * The first row of the sea under each post, where its reflection starts. The
 * two in the middle of the arm have boards under them, and theirs shows past
 * the arm's edge.
 */
const WATER_ROW: Readonly<Record<string, number>> = {
    'lamp-left-1': 421,
    'lamp-right-1': 429,
    'lamp-left-2': 505,
    'lamp-right-2': 505,
    'lamp-left-3': 597,
    'lamp-right-3': 597,
    'lamp-left-4': 592,
    'lamp-right-4': 592,
};

/** The posts whose light runs down the water, in the streaks' order. */
export const LANDING_STREAK_LAMPS: readonly LandingLamp[] = LANDING_LAMPS.filter(lamp => WATER_ROW[lamp.object.id] !== undefined);

/** Every reflection on the water: the posts', then the lantern moon's. */
export const LANDING_STREAKS: readonly SeaStreak[] = [
    ...LANDING_STREAK_LAMPS.map(lamp => ({ x: lamp.light.light.x, waterY: WATER_ROW[lamp.object.id], moon: false })),
    { x: 334, waterY: 411, moon: true },
];
