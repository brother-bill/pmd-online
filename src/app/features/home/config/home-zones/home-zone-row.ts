import type { MapPoint } from '../../../town/scenes/district/district-map';
import type { ZoneSlug } from '../../../../shared/config/zones/zone-registry';

/**
 * What a home zone states for itself — the ONE row a batch adds to offer a
 * friend area at the deed (doc 22, "Which friend areas are homes").
 *
 * - `water` is true only where the map authors a `pond` point
 *   (`terrain-descriptor.spec.ts` holds the two together);
 * - `spawn` is the map's own authored `spawn` point, repeated so the
 *   descriptor's fallback lands on the same cell;
 * - `width`/`height` are the map's native px, which is the painting's
 *   (`zone-manifest.json`): `PLOT_LIGHTING` sizes the zone's light from them.
 */
export interface HomeZoneRow {
    readonly id: ZoneSlug;
    readonly water: boolean;
    readonly spawn: MapPoint;
    readonly width: number;
    readonly height: number;
}

/**
 * One map batch's share of the friend areas (#2613).
 *
 * A friend area moves from `pending` to `offered` when its batch lands the
 * map, the fixture and the row; `excluded` names a registry row that will
 * never be a home, and why. `terrain-descriptor.spec.ts`'s ledger holds every
 * friend-area row of the zone registry to exactly one of those, across all
 * the batches, so a slug cannot be dropped or offered twice.
 */
export interface HomeZoneBatch {
    readonly offered: readonly HomeZoneRow[];
    readonly pending: readonly ZoneSlug[];
    readonly excluded?: Readonly<Partial<Record<ZoneSlug, string>>>;
}
