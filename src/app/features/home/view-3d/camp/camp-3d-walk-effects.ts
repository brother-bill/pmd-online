import type * as THREE from 'three';

import { particleSheetPath } from '../../../../shared/lib/three/particle-sheet-path';
import type { ParticleFlipbookSheet } from '../../../../shared/lib/three/particle-flipbook';
import { EmoteParticles } from '../shared/home-3d-emote-particles';
import { Camp3dDigOutline, Camp3dWater } from './camp-3d-effects';
import type { CampHeightfield } from './camp-heightfield';

/** What the 2D plot plays over the yard: the dig target, a watering's drops and splash, the emote particles. */
export interface CampWalkEffects {
    readonly dig: Camp3dDigOutline;
    readonly water: Camp3dWater;
    readonly emotes: EmoteParticles;
}

/** Built and stood in `scene`. In the editor's chunk with what it builds: the camp's own is at its cap. */
export function campWalkEffects(
    scene: THREE.Object3D,
    field: CampHeightfield,
    images: { image(path: string): Promise<THREE.Texture> },
    find?: (shortKey: string) => ParticleFlipbookSheet | null,
): CampWalkEffects {
    const sheet = (key: string) => find?.(key) ?? null;
    const texture = (art: ParticleFlipbookSheet) => images.image(particleSheetPath(art));
    const dig = new Camp3dDigOutline(field);
    const water = new Camp3dWater(field, { sheet, texture });
    const emotes = new EmoteParticles({ name: 'camp-3d-emote', sheet, texture, place: effect => field.toWorld(effect.x, effect.y) });
    scene.add(dig.mesh, water.group, emotes.group);
    return { dig, water, emotes };
}
