import { BALANCE } from '../../../../shared/config/balance.config';
import type { ColliderSpec, MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import type { ZoneAmbienceLamp } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';

/*
 * Where a Friend Area lamp is solid: the geometry `ZoneLamps` stands up, kept
 * apart from its renderer so a sidecar's spec can ask it without loading the
 * lighting chunks (which moves the light map's chunk under other specs).
 */

/** Whether `point` is inside any of `colliders` (edges included). */
export function colliderCovers(point: MapPoint, colliders: readonly ColliderSpec[]): boolean {
    return colliders.some(c => c.kind === 'rect'
        ? point.x >= c.x && point.x <= c.x + c.w && point.y >= c.y && point.y <= c.y + c.h
        : Math.hypot(point.x - c.cx, point.y - c.cy) <= c.r);
}

/** A lamp's footprint: centred on its foot, its width a share of the art's (`frameWidth`), clamped. */
export function zoneLampFootprint(lamp: Pick<ZoneAmbienceLamp, 'x' | 'y'>, frameWidth: number): MapRect {
    const { widthShare, minWidth, maxWidth, height } = BALANCE.zoneNight.lamps.footprint;
    const w = Math.min(maxWidth, Math.max(minWidth, Math.round(frameWidth * widthShare)));
    return { x: lamp.x - w / 2, y: lamp.y - height / 2, w, h: height };
}
