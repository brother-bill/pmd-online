import { FISHING_3D } from './fishing-3d.config';

/** Café 3D presentation only. Kitchen rules remain in `BALANCE.restaurant`. */
export type Cafe3dQuality = 'full' | 'light';

export const CAFE_3D = {
    cellWorld: 0.42,
    wallHeight: 0.7,
    cameraFovDeg: 48,
    cameraNear: 0.05,
    cameraFar: 80,
    worldPerTexel: 1 / 38,
    maxDevicePixelRatio: 2,
    /**
     * The café's orbit (`PmdOrbitCamera`): the lake's, as it has been since
     * the café shipped. Its own numbers go here when it wants them.
     */
    orbit: FISHING_3D.orbit,
    light: {
        /** Pixel art gains little from density above one on a phone. */
        maxDevicePixelRatio: 1,
        /** Decorative furniture/grid is the first thing Auto removes. */
        showDecor: false,
    },
    autoQuality: {
        warmupMs: 1_000,
        sampleMs: 2_000,
        minFps: 30,
    },
    maxGzipBytes: 155 * 1024,
    paletteTileset: 'TinyWoods',
    paletteVariant: '0',
} as const;
