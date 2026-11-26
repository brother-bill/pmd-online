/**
 * Where a player arrives on the three town maps, as plain data.
 *
 * The descriptors (`square-stations.ts`, `guild-grounds-stations.ts`,
 * `landing-stations.ts`) read these, and so does
 * `scripts/audit-map-collision.ts`, which floods each map from the point the
 * game really puts the player on. That script runs under plain Node, and a
 * descriptor module reaches Phaser's browser build through its lighting and
 * its world art (`window is not defined`, 2026-11-26). So this file imports
 * types only: keep it that way, or the audit stops running.
 */
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';

/** First visit to the square, and anything with no road behind it: its middle. */
export const SQUARE_SPAWN_DEFAULT: MapPoint = { x: 300, y: 300 };

/** Up the square's north road → in at the Guild Grounds' carved south opening. */
export const NORTH_HUB_SPAWN = 'spawn-south';

/** Down the square's south road → in at the top of the Landing's beach path. */
export const SOUTH_HUB_SPAWN = 'entrance_north';
