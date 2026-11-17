import { subtractGroundRect } from '../../../shared/lib/home-draw/yard-ground';
import type { GroundSurface } from '../../../shared/lib/home-draw/yard-ground';
export { GROUND_TIMBER, groundSurfaceTiles, groundSupportTiles, subtractGroundRect } from '../../../shared/lib/home-draw/yard-ground';
export type { GroundSurface, GroundSurfaceTile } from '../../../shared/lib/home-draw/yard-ground';
import type { ColliderSpec, MapRect } from './district-map';

/** Reject authoring that would paint over protected scenery, including a circle's bounds. */
export function safeGroundSurfaces(raw: readonly ColliderSpec[], surfaces: readonly GroundSurface[], water: readonly number[]): readonly GroundSurface[] {
    const protectedBounds = raw.flatMap((collider, index) => water.includes(index) && collider.kind === 'rect' ? [] : [
        collider.kind === 'rect' ? collider : { x: collider.cx - collider.r, y: collider.cy - collider.r, w: collider.r * 2, h: collider.r * 2 },
    ]);
    const overlaps = surfaces.some(surface => protectedBounds.some(rect =>
        surface.x < rect.x + rect.w && surface.x + surface.w > rect.x && surface.y < rect.y + rect.h && surface.y + surface.h > rect.y));
    return overlaps ? Object.freeze([]) : surfaces;
}

/** Only explicit water under successfully drawn supports changes; raw input never changes. */
export function supportedGroundColliders(raw: readonly ColliderSpec[], rendered: readonly GroundSurface[], water: readonly number[] = []): ColliderSpec[] {
    if (!rendered.length) return raw.map(collider => ({ ...collider }));
    return raw.flatMap<ColliderSpec>((collider, index) => {
        if (collider.kind === 'circle' || !water.includes(index)) return [{ ...collider }];
        let parts: MapRect[] = [{ x: collider.x, y: collider.y, w: collider.w, h: collider.h }];
        for (const surface of rendered) parts = parts.flatMap(rect => subtractGroundRect(rect, surface));
        return parts.map(rect => ({ kind: 'rect' as const, ...rect }));
    });
}
