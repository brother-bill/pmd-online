import type { ZoneRegistryEntry } from '../lib/zones/zone-contract';
import { ZONE_REGISTRY as ROWS } from './zone-registry.generated';

export { isPresentable } from '../lib/zones/zone-contract';
export type { ZoneSource, ZoneTag, ZoneFrames, ZoneRegistryEntry } from '../lib/zones/zone-contract';
export type { ZoneSlug } from './zone-registry.generated';

/** One generated table; widened here so consumers can read optional metadata. */
export const ZONE_REGISTRY: readonly ZoneRegistryEntry[] = ROWS;
