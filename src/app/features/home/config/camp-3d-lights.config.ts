import type { ModelTier } from '../../../shared/config/model-registry';

/**
 * The camp's furniture lights (the camp 3D furniture lights ticket): a yard
 * piece whose row declares `emissive` lights the camp at dusk and night,
 * through `furniture-light-3d.ts` (the room's lamps' own rules) and the
 * room's `Home3dLamps` (`camp-3d-lights.ts` wires them). Free of three.js.
 *
 * - **`pointLights`**: the pool's point lights a tier hands out, by the
 *   setting's model tier, on the settings where the campfire lights
 *   (`campFireAlive`: `CAMP_3D_VFX.fire.fromDensity` of cover and up). The
 *   pool is built at the largest of them (`CAMP_LIGHT_POOL_MAX`) with the
 *   scene and never changes: the tier's share are in the scene's light
 *   count, the rest hidden, so the count moves only when the setting does
 *   (every lit program is compiled for it). The `phone` model tier hands
 *   out none, as the room's phone tier does: Low, Medium and the software
 *   row glow instead (below). Per preset that is software 0, Low 0,
 *   Medium 0, High 4, Ultra 6; a Custom row reads its own tier and cover.
 * - **`daylight`**: how much of the day each of the look's rows is, mixed
 *   by its blend (`mixByTime`); the lights' strength is the rest
 *   (`furnitureLightStrength`), so none at noon, `1 - golden` at dusk, all
 *   of it at night, rising with the night's share.
 * - **`glow`**: a tier with no point light lays a soft pool on the ground
 *   under each of the nearest `max` lit pieces instead, all of them one
 *   instanced draw (as the 2D yard's ground-light band does): `glowOfReach`
 *   of the light's reach across, at `glowAlpha`, `glowLift` over the ground
 *   (clear of it in the depth buffer, over the contact blobs'
 *   `CAMP_3D.view.shadowLift`, so a piece's pool lights its own blob).
 *   `max` is the largest yard's slot cap and a dressing campfire, with room.
 *   Each pool is a soft disc (`home3dSoftPatchTexture`), sized by its own
 *   piece's light, never the yard's, and `glowAlpha` at the flicker's high
 *   stays under the campfire's own glow (`CAMP_3D_VFX.fire.glow.opacity`):
 *   0.55 put three lanterns' pools far over anything else in the night
 *   (operator screenshots 2026-11-19, the Forest at 01:30 on the software
 *   preset), so a lamp never outshines the fire.
 * - **`actorTint`**: on a glow tier an actor standing in a piece's reach
 *   takes its colour through the billboard's tint, up to `gain` over white
 *   (`Home3dLamps.glowTintAt`); on a lit tier the pool's lights light it
 *   as they light a card.
 * - **`campFirePieces`**: placed rows that burn as the dressing's campfire
 *   does (`CampFire`: flames, embers and its own light): every campfire row
 *   since 2026-11-25 (the plain campfire, the stone set and the explorer
 *   set), the rows `CAMP_3D_PIECE_FLAMES` gives the `campfire` kind. A
 *   piece with a `CampFire` gives its light once: the fire's on the
 *   settings where the fire lights, a glow below them, never a pool light
 *   as well. Torches, lanterns and a candle keep the pool's light and show
 *   a small flame (`camp-3d-piece-flames.ts`).
 */
export const CAMP_3D_LIGHTS = {
    pointLights: { phone: 0, desktop: 4, high: 6 } satisfies Readonly<Record<ModelTier, number>>,
    daylight: { day: 1, golden: 0.55, night: 0 },
    glow: { max: 16, glowOfReach: 1.2, glowAlpha: 0.3, glowLift: 0.012 },
    actorTint: { gain: 0.6 },
    campFirePieces: ['campfire', 'campfire_set', 'explorer_campfire_set'] as readonly string[],
} as const;

/** The pool every camp scene builds: its largest tier's share, so a setting only ever hides lights. */
export const CAMP_LIGHT_POOL_MAX = Math.max(...Object.values(CAMP_3D_LIGHTS.pointLights));
