import { BALANCE } from '../../../shared/config/balance.config';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import type { BloomStyle } from '../../../shared/lib/lighting/lighting.types';

/**
 * A placed piece's night light (`FurnitureDef.emissive`, the crafting v2
 * follow-ups) — a PURE module.
 *
 * Nothing new draws it: the yard's outdoor lighting already gives an
 * emissive target a bloom (Ampharos, the lit anchors), at zero by day and up
 * with the hour. A piece hands that path this style, and `placed-props.ts`
 * registers its sprite with it. A room has no outdoor lighting, so indoors
 * the same piece stands unlit, as every piece does there. The 3D views'
 * light from the same row is `furniture-light-3d.ts`.
 */

/**
 * The bloom a piece's sprite carries, or undefined for a piece that gives
 * no light. `box` is its feet-anchored draw box: the drawn height and the
 * px its frame drops under the contact line (the sprite's origin is the
 * frame's bottom, so the light is lifted by both).
 */
export function furnitureBloom(def: FurnitureDef, box: { h: number; feet: number }): BloomStyle | undefined {
    const light = def.emissive;
    if (!light) return undefined;
    const tuning = BALANCE.furnitureGlow;
    const width = light.radius * 2;
    return {
        color: light.color,
        width,
        height: width * tuning.heightOfWidth,
        lift: box.feet + box.h * (light.lift ?? tuning.liftOfArt),
        ...(light.flicker ? {} : { steady: true }),
    };
}
