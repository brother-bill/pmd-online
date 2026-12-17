import { Scenes } from '../../../../shared/enums/scenes';

/**
 * Each region map's painting (art pass 2, `feature/region/…`), and each
 * story set's (`feature/set/…`), by the map's scene key: the one place the
 * paths are written. `region-maps.ts` hangs
 * them on the descriptors, and a town map handing a story scene to a region
 * (`region-story-handoff.ts`) loads one ahead of the hand-off without pulling
 * the region chunk into the main bundle. Phaser-free.
 */
export const REGION_PAINTINGS = {
    [Scenes.RegionSaltlight]: 'feature/region/saltlight.png',
    [Scenes.RegionSkyreach]: 'feature/region/skyreach.png',
    [Scenes.RegionHalfturn]: 'feature/region/halfturn.png',
    [Scenes.RegionObservatory]: 'feature/region/observatory.png',
    [Scenes.RegionHarrowfield]: 'feature/region/harrowfield.png',
    [Scenes.RegionLastlight]: 'feature/region/lastlight.png',
    // The story sets (doc 70 §14.1, `docs/reference/story-sets/`).
    [Scenes.SetHideout]: 'feature/set/hideout.png',
    [Scenes.SetTemporalSummit]: 'feature/set/temporal-summit.png',
    // Painted by a fleet agent, 2026-12-15 (`docs/reference/region-paintings/`).
    [Scenes.RegionEvensong]: 'feature/region/evensong.png',
} as const satisfies Partial<Record<Scenes, string>>;

export type RegionMapScene = keyof typeof REGION_PAINTINGS;
