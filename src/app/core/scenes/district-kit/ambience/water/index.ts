export { WATER_GLINT_TEXTURE, WaterRenderer, ZoneAmbienceBudget, waterAtlasClaim } from './water-renderer';
export type { WaterRendererOptions, ZoneAmbienceUse } from './water-renderer';
export { rasterWaterRegions, iterateWaterRegions, pointInWaterPolygon } from './water-regions';
export type { RasterWaterRegion } from './water-regions';
export { bakeWaterFrame, flowWaterPhase, normalizedWaterDirection, waterFrameIndex, waterCycleSeconds, wrapWater } from './water-frame';
export { glintArmLength, glintShape, glintsForQuality, placeRegionGlints, regionGlints, thinWaterGlints, waterGlintLevel } from './water-glints';
export type { WaterGlintSpot } from './water-glints';
// Colour detection is available to authoring callers; runtime regions use polygons.
export { extractWaterMask, rgbToHsl } from '../../district-water-mask';
export type { PixelBuffer } from '../../district-water-mask';
