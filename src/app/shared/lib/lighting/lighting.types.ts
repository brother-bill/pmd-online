import type Phaser from 'phaser';

export interface Point { readonly x: number; readonly y: number }
export interface OpeningRegion extends Point { readonly width: number; readonly height: number }
/** Source-image coordinates. The rectangle is a hard boundary, including the rim. */
export interface WindowSeed extends Point {
    readonly opening: OpeningRegion;
    readonly maxPixels?: number;
    readonly rimPixels?: 1 | 2;
    /** Optional source-art luminance palette; otherwise use the shared channel threshold. */
    readonly darkLuminance?: number;
    readonly rims?: readonly [
        { readonly luminance: number; readonly colour: number; readonly alpha: number },
        { readonly luminance: number; readonly colour: number; readonly alpha: number },
    ];
}
export interface GroundPool extends Point {
    readonly depth: number;
    readonly width?: number;
    readonly height?: number;
    readonly strength?: number;
}
/** Authored footprint + extrusion height; never derived from dark artwork. */
export interface BuildingShadow {
    readonly points: readonly Point[];
    readonly height: number;
    readonly depth: number;
}
export interface LightingProfile {
    readonly alwaysDaytime?: boolean;
    /**
     * The map draws its night as a light map (`light-map.ts`), which owns the
     * whole night: its ambient is the hour's tint and the actors' evening
     * grade, over everything. The renderer then darkens nothing (no tint, no
     * grade, no dusk bake, no window glow), so nothing darkens twice; it
     * keeps only the sun's shadows by day.
     */
    readonly lightMap?: boolean;
    readonly reducedMotion?: boolean;
    readonly pools?: readonly GroundPool[];
    readonly buildingShadows?: readonly BuildingShadow[];
    /** Lit openings in the map's own art, in its pixels: the below painting on a
     * painted map, the composed tile layers on a tile map. `DistrictLighting.mount`
     * is the one reader. */
    readonly windows?: readonly WindowSeed[];
}
export interface LightingFrame {
    readonly tint: number;
    readonly duskMix: number;
    readonly nightStrength: number;
    readonly emissiveStrength: number;
    readonly shadow: Point;
    readonly lightModulation: number;
}
export type LightingSprite = Phaser.GameObjects.Image | Phaser.GameObjects.Sprite;
export type CornerTints = readonly [number, number, number, number];
/**
 * A surface's own painted night, on a sheet loaded beside its day art. The
 * day sheet and this one share a grid but not a frame prefix, so the target
 * names the mapping rather than leaving the renderer to copy a frame name.
 */
export interface AuthoredNight {
    /** Texture key of the loaded night sheet. The renderer never frees it. */
    readonly texture: string;
    /** The night frame for the day frame on screen; undefined for none. */
    frameFor(dayFrame: string): string | undefined;
}
/** How one emissive target's bloom draws (`LightingTarget.bloom`). */
export interface BloomStyle {
    /** The light's RGB, filled into the shared glow's falloff. Absent: the glow's own warm color. */
    readonly color?: number;
    /** Drawn size, world px. */
    readonly width: number;
    readonly height: number;
    /** World px above the sprite's origin the light centers on. */
    readonly lift?: number;
    /** Holds still at the hour's strength: no pulse or flicker (a statue's glow, not a flame). */
    readonly steady?: boolean;
}
export interface LightingTarget {
    readonly sprite: LightingSprite;
    /** Painted/animated surfaces bake once. Actors and decorations use composed tint. */
    readonly kind: 'surface' | 'actor';
    readonly windows?: readonly WindowSeed[];
    /** Required for windows: a world band above the surface, below occluding actors. */
    readonly emissionDepth?: number;
    readonly projectedShadow?: boolean;
    /** Ampharos and other authored actor lights share the window emission threshold. */
    readonly emissive?: boolean;
    readonly lightDepth?: number;
    /**
     * An emissive target's own light. Absent: the shared bloom
     * (`BALANCE.lighting.glow`'s size and warm color, on the sprite's origin,
     * breathing with the hour's pulse and flicker).
     */
    readonly bloom?: BloomStyle;
    /**
     * Surfaces only. When its texture is loaded and maps the frame on screen,
     * this replaces the generated dusk bake, window masks and bloom: the art
     * already carries its night palette and its lit openings.
     */
    readonly authoredNight?: AuthoredNight;
}
export interface LightingRegistration {
    /** Update semantic tint here, never feed the already lit tint back into the grade. */
    setBaseTint(tint: number | CornerTints, mode?: number): void;
    destroy(): void;
}
export interface LightingLifecycle {
    update(frame: LightingFrame): void;
    suspend(): void;
    resume(): void;
    destroy(): void;
}
/**
 * A registered surface as it is drawn now: its day draw and the night twin
 * laid over it at the same transform (the dusk bake or an authored night),
 * when there is one. A probe reads both (`__pmdTestApi.timeOfDayLayer`):
 * the time of day on a surface is the pair, so the pair must share bounds.
 */
export interface LightingSurfaceDraw {
    readonly day: LightingSprite;
    readonly night?: Phaser.GameObjects.Image;
}
export interface LightingRenderer extends LightingLifecycle {
    register(target: LightingTarget): LightingRegistration;
}
export interface TextureLease<T> {
    readonly ready: Promise<T | null>;
    release(): void;
}
export interface DerivedResource { readonly bytes: number; destroy(): void }
