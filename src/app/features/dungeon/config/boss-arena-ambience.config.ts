import type { ZonePaintingDimensions } from '../../../shared/lib/zone-ambience/zone-ambience-contract';

/** Native painting geometry, independent of animation pages and display crops. */
export const BOSS_ARENA_AMBIENCE: Readonly<Record<string, Readonly<{
    painting: ZonePaintingDimensions; sidecarUrl: string;
}> | undefined>> = {
    'mt-thunder': { painting: { width: 432, height: 352 }, sidecarUrl: 'zone-ambience/mt-thunder.json' },
    'mt-blaze': { painting: { width: 536, height: 480 }, sidecarUrl: 'zone-ambience/mt-blaze.json' },
    'mt-faraway': { painting: { width: 504, height: 448 }, sidecarUrl: 'zone-ambience/mt-faraway.json' },
    'northern-range': { painting: { width: 432, height: 280 }, sidecarUrl: 'zone-ambience/northern-range.json' },
    'stormy-sea': { painting: { width: 480, height: 392 }, sidecarUrl: 'zone-ambience/stormy-sea.json' },
    'magma-cavern': { painting: { width: 432, height: 352 }, sidecarUrl: 'zone-ambience/magma-cavern.json' },
    'sky-tower': { painting: { width: 528, height: 496 }, sidecarUrl: 'zone-ambience/sky-tower.json' },
    'mt-steel': { painting: { width: 440, height: 336 }, sidecarUrl: 'zone-ambience/mt-steel.json' },
};
