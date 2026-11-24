import { LookSwitches, pinnedTownLight, type LookTarget } from '../../../../shared/lib/three/look-switches';
import type { Home3dScene } from './home-3d-scene';

export { pinnedTownLight };

/**
 * The room probe's probe-only half (`__pmdTestApi.home3d.look` and the
 * pinned hour of `setTimeOfDay`). The view reaches this module through a
 * dynamic import, so it is a chunk of its own that no player fetches
 * (`home-3d-chunk.spec.ts`), and the scene carries no accessor for it: the
 * members it reads are read here by name.
 */
export interface RoomLook {
    /** The stage's renderer and scene, the flat ambient, the actors and the placed pieces; the room has no post chain. */
    readonly target: LookTarget;
    readonly LookSwitches: typeof LookSwitches;
}

export function roomLook(scene: Home3dScene | null): RoomLook | null {
    if (!scene) return null;
    const stage = scene['stage'];
    const target: LookTarget = {
        renderer: stage.renderer,
        scene: stage.scene,
        post: () => null,
        ambient: scene['ambient'],
        sprites: () => scene['actors'].billboards().map(entry => entry.billboard.mesh),
        pieceObjects: instanceId => (scene['disposed'] ? [] : scene['room'].pieceObjects(instanceId)),
    };
    return { target, LookSwitches };
}
