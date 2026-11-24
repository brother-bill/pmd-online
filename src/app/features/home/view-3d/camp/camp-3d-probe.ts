import * as THREE from 'three';

import { LookSwitches, type LookTarget } from '../../../../shared/lib/three/look-switches';
import type { Home3dActorReach } from '../home/home-3d-actors';
import type { Camp3dScene, Camp3dWalkerClearance } from './camp-3d-scene';

/**
 * The camp probe's probe-only half (`__pmdTestApi.camp3d.look` and
 * `walkerClearance`). The view reaches this module through a dynamic import,
 * so it is a chunk of its own that no player fetches
 * (`camp-3d-chunk.spec.ts`: the camp's chunk had 13 B left under its cap on
 * 2026-11-24). The scene carries no accessor for it; the members it reads
 * are read here by name.
 */

/**
 * Every drawn Pokémon and the house's standing box, world units (owner
 * 2026-11-21): each one's feet and its body's reach (`PmdBillboard.reach`).
 * Null with no scene.
 */
export function campWalkerClearance(scene: Camp3dScene | null): Camp3dWalkerClearance | null {
    if (!scene) return null;
    const object = scene['props'].houseObject();
    const box = object ? new THREE.Box3().setFromObject(object) : null;
    const actors: Home3dActorReach[] = [];
    scene['actors'].each((actor, billboard) => {
        if (billboard.mesh.visible) actors.push({ id: actor.id, x: actor.anchor.x, z: actor.anchor.z, ...billboard.reach(scene['camera']) });
    });
    return { house: box && !box.isEmpty() ? { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z } : null, actors };
}

/** Doc 79's look switches over a camp: the target the switches act on, and their class. */
export interface CampLook {
    /** The renderer, the scene, the post chain's AO pass while it draws, the actors and the yard's pieces. */
    readonly target: LookTarget;
    readonly LookSwitches: typeof LookSwitches;
}

export function campLook(scene: Camp3dScene | null): CampLook | null {
    if (!scene) return null;
    const target: LookTarget = {
        renderer: scene['renderer'],
        scene: scene['scene'],
        post: () => {
            const post = scene['post'];
            if (!post || !scene['postActive']) return null;
            return {
                ambientOcclusion: scene['graphics'].ambientOcclusion,
                setAmbientOcclusion: (on: boolean) => post.setEffects({ ambientOcclusion: on, bloom: scene['graphics'].bloom }),
            };
        },
        ambient: null,
        sprites: () => scene['actors'].billboards().map(entry => entry.billboard.mesh),
        pieceObjects: instanceId => scene['props'].pieceObjects(instanceId),
    };
    return { target, LookSwitches };
}
