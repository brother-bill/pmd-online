import { FACE_IN_PLACE_BUTTON, FACE_IN_PLACE_KEYS } from '../../../shared/config/dungeon-grid/dungeon.config';

/**
 * The turn-in-place hold a town walker is armed with (`HubWorldPlayer.
 * enableFaceInPlace`): Phaser key names, and one pad button or none.
 */
export interface FaceInPlaceRoutes {
    readonly keys: readonly string[];
    readonly button: number | null;
}

/**
 * The town's turn-in-place hold, less whatever the map already binds.
 *
 * It is the dungeon's hold (`FACE_IN_PLACE_KEYS`, `FACE_IN_PLACE_BUTTON`:
 * Z, C, R and Ⓨ), so one hold turns the player without a step in town and
 * on a floor alike. A map that binds one of those routes to an action of its
 * own keeps it, and the hold gives it up there rather than one press doing
 * two things (the owner's rule, 2026-10-06): the camp's Ⓨ opens the editor
 * and its C recenters the 3D camera, so on the camp the hold is Z and R.
 *
 * `takenKeys` are binding tokens (`keyToken`: lower case, `' '` for Space),
 * `takenButtons` pad indices; a chord (`ctrl+c`) does not take the bare key.
 */
export function faceInPlaceRoutes(takenKeys: readonly string[], takenButtons: readonly number[]): FaceInPlaceRoutes {
    const taken = new Set(takenKeys.map(key => key.toLowerCase()));
    return {
        keys: FACE_IN_PLACE_KEYS.filter(key => !taken.has(key.toLowerCase())),
        button: takenButtons.includes(FACE_IN_PLACE_BUTTON) ? null : FACE_IN_PLACE_BUTTON,
    };
}
