import type { ZoneRegistryEntry } from './zone-contract';
import { ZONE_REGISTRY as ROWS } from './zone-registry.generated';

export { isPresentable } from './zone-contract';
export type { ZoneSource, ZoneTag, ZoneFrames, ZoneRegistryEntry } from './zone-contract';
export type { ZoneSlug } from './zone-registry.generated';

/** One generated table; widened here so consumers can read optional metadata. */
export const ZONE_REGISTRY: readonly ZoneRegistryEntry[] = ROWS;
