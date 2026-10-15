import type { ZoneAmbiencePoint, ZonePaintingDimensions } from './zone-ambience-contract';

/** Top-left and extents in native pixels (or world pixels for the room input). */
type Rectangle = Readonly<ZoneAmbiencePoint & ZonePaintingDimensions>;

/** Runtime configuration, never sidecar data. No camera, UI or DPR scaling. */
export interface ZoneAmbiencePresentation {
    readonly scale: number;
    /** World position of the crop's top-left; native zero when there is no crop. */
    readonly origin: ZoneAmbiencePoint;
    readonly crop?: Rectangle;
    readonly depth?: number;
}

/** No crop: preserve existing district positions, sizes and overflow. */
export function identityZoneAmbiencePresentation(depth?: number): ZoneAmbiencePresentation {
    return Object.freeze({ scale: 1, origin: Object.freeze({ x: 0, y: 0 }),
        ...(depth === undefined ? {} : { depth }) });
}

const IDENTITY = identityZoneAmbiencePresentation();

/** Same integer cover and floor-centred native crop as the boss painting. */
export function nativeCoverZoneAmbiencePresentation(
    native: ZonePaintingDimensions, room: Rectangle, depth?: number,
): ZoneAmbiencePresentation {
    const scale = Math.max(1, Math.ceil(Math.max(room.width / native.width, room.height / native.height)));
    const width = room.width / scale, height = room.height / scale;
    return Object.freeze({ scale, origin: Object.freeze({ x: room.x, y: room.y }),
        crop: Object.freeze({ x: Math.floor((native.width - width) / 2),
            y: Math.floor((native.height - height) / 2), width, height }),
        ...(depth === undefined ? {} : { depth }) });
}

export function projectZoneAmbiencePoint(
    point: ZoneAmbiencePoint, presentation: ZoneAmbiencePresentation = IDENTITY,
): ZoneAmbiencePoint {
    return { x: presentation.origin.x + (point.x - (presentation.crop?.x ?? 0)) * presentation.scale,
        y: presentation.origin.y + (point.y - (presentation.crop?.y ?? 0)) * presentation.scale };
}

export interface ZoneAmbienceSpriteClip {
    readonly visible: boolean;
    /** Source-frame pixels, relative to the original frame's top-left. */
    readonly crop: Rectangle;
}

/**
 * Intersect a sprite's native top-left rectangle before projection. nativeScale
 * is native painting pixels per source-frame pixel, independent of cover scale.
 * Keep the sprite's projected original position when applying this frame crop.
 */
export function clipZoneAmbienceSprite(
    sprite: Rectangle, presentation: ZoneAmbiencePresentation = IDENTITY, nativeScale = 1,
): ZoneAmbienceSpriteClip {
    const crop = presentation.crop;
    const left = crop ? Math.max(sprite.x, crop.x) : sprite.x;
    const top = crop ? Math.max(sprite.y, crop.y) : sprite.y;
    const right = crop ? Math.min(sprite.x + sprite.width, crop.x + crop.width) : sprite.x + sprite.width;
    const bottom = crop ? Math.min(sprite.y + sprite.height, crop.y + crop.height) : sprite.y + sprite.height;
    if (right <= left || bottom <= top) return { visible: false, crop: { x: 0, y: 0, width: 0, height: 0 } };
    return { visible: true, crop: { x: (left - sprite.x) / nativeScale, y: (top - sprite.y) / nativeScale,
        width: (right - left) / nativeScale, height: (bottom - top) / nativeScale } };
}
