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
export interface LightingRenderer extends LightingLifecycle {
    register(target: LightingTarget): LightingRegistration;
}
export interface TextureLease<T> {
    readonly ready: Promise<T | null>;
    release(): void;
}
export interface DerivedResource { readonly bytes: number; destroy(): void }
