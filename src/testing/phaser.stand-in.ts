import { phaserModuleMock } from './phaser.mock';

/**
 * What a bare `phaser` import resolves to under `pnpm run test:dir`
 * (`vitest.dir.config.ts` aliases the package here), the shared test double
 * as a plain module.
 *
 * `phaser.setup.ts`'s `vi.mock('phaser', …)` still mocks every spec file, and a
 * spec's own `vi.mock('phaser', …)` still replaces it. This file is only for
 * the one moment no mock is registered: vitest keys `vi.mock` by the spec
 * file that is running (`VitestMocker.getMockerRegistry`), and a new file's
 * registry is empty until its setup files have run again. Under
 * `isolate: false` a timer or `import()` a previous file left running can
 * land in that gap. With the package itself there, the import evaluated REAL
 * Phaser, whose module-scope canvas probe (`CanvasFeatures.checkInverseAlpha`)
 * throws under jsdom: "Cannot set properties of null (setting 'fillStyle')",
 * an unhandled rejection blamed on whichever file had just started, with
 * every test green and vitest's exit non-zero (`quiz-sitting.spec.ts` on the
 * 2026-12-18 full run, a spec whose imports never reach Phaser). Measured
 * then: about 500 timers per full run fire in a later file than the one
 * that set them, so the fix is this gap closing, not one spec waiting.
 *
 * Only the bare specifier is aliased: `phaser/package.json` and
 * `phaser/src/...` (read by `water-presentation.integration.spec.ts`) are
 * the real files.
 */
const phaser = phaserModuleMock() as Record<string, unknown> & { default: unknown };

export default phaser.default;
export const Scene = phaser['Scene'];
export const Events = phaser['Events'];
export const Input = phaser['Input'];
export const TintModes = phaser['TintModes'];
export const BlendModes = phaser['BlendModes'];
export const Geom = phaser['Geom'];
export const Math = phaser['Math'];
export const Scenes = phaser['Scenes'];
export const Core = phaser['Core'];
export const GameObjects = phaser['GameObjects'];
export const Textures = phaser['Textures'];
export const Loader = phaser['Loader'];
export const Animations = phaser['Animations'];
export const Cameras = phaser['Cameras'];
