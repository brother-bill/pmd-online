import { CAMP_WALK, campPieceSolid } from '../../config/camp-walk.config';
import { smoothstep } from './camp-noise';
import type { SceneryPlacement } from './camp-3d-scenery';
import type { CampHeightfield } from './camp-heightfield';
import type { CampWorld } from './camp-world';

/**
 * The camp's heightfield as its walkers' feet meet it: the ground, with a
 * smooth hump over each low solid prop (`CAMP_WALK`: a snow lump, a small red
 * rock), so whoever crosses one steps up onto it and down again (doc 67
 * §5.4). Presentation only: the walk is the plot's, and only `toWorld`, which
 * stands the actors (`camp3dActors`), is raised.
 *
 * Handed to the scene with the bushes' builds (`CampCrowns.stepField`), whose
 * chunk is there before the first frame: the camp's own is at its ceiling.
 */
export function campStepField(placements: readonly SceneryPlacement[], world: Pick<CampWorld, 'heightAt' | 'field'>): CampHeightfield {
    const { field } = world;
    const { rise, reachPx, flat } = CAMP_WALK.step;
    const steps = placements.flatMap(p => {
        const top = p.y + p.height - world.heightAt(p.x, p.z);
        return p.solid && !campPieceSolid(p.kind, top) ? [{ x: p.x, z: p.z, r: Math.max(p.hx, p.hz), top: top * rise }] : [];
    });
    if (steps.length === 0) return field;
    const reach = reachPx * field.worldPerPx;
    return {
        ...field,
        toWorld: (px, py) => {
            const at = field.toWorld(px, py);
            let up = 0;
            for (const s of steps) up = Math.max(up, s.top * (1 - smoothstep(s.r * flat, s.r + reach, Math.hypot(at.x - s.x, at.z - s.z))));
            return { ...at, y: at.y + up };
        },
    };
}
