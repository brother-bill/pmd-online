import { isRecord } from '../../../../shared/lib/util/is-record';
import type { SetOutResult } from '../../../dungeon/ui/dialog/set-out-dialog/set-out-dialog.component';

/**
 * A Set Out choice handed to the square (doc 68 §5: "that region's dungeons
 * as doors on the map").
 *
 * A region map opens Set Out Exploring itself (`WorldMapService.openGate`,
 * on one of its doors or on the region), and the square is where every run
 * starts: the SOS refusal, a parked expedition's resume, the unfinished-run
 * offer, a claimed rescue's seed, the seeded runs, the Pit and the Raid all
 * live on its one path (`HubWorldScene.takeSetOutResult`). So the map does
 * not start anything. It walks to the square under the curtain carrying the
 * gate's answer, and the square takes it at entry exactly as it takes an
 * answer from its own gate. Never a second copy of `launchRun`.
 *
 * ```ts
 * this.transitionTo(Scenes.HubWorld, { setOut: result } satisfies HubSetOutArrival);
 * ```
 */
export interface HubSetOutArrival {
    setOut: SetOutResult;
}

/**
 * The Set Out answer this entry carries, if any. Only the shapes the gate
 * closes with pass: a visit (a region and its scene), a story run (its id),
 * a Join of the party's run (its dungeon, or null for "wherever it is"), or
 * a place, the Pit, the Raid or a seeded run (an `id`).
 */
export function setOutIn(data: object | undefined): SetOutResult | null {
    const setOut: unknown = (data as Partial<HubSetOutArrival> | undefined)?.setOut;
    if (!isRecord(setOut)) return null;
    if (setOut['kind'] === 'visit') {
        return typeof setOut['regionId'] === 'string' && typeof setOut['sceneKey'] === 'string'
            ? (setOut as unknown as SetOutResult)
            : null;
    }
    if (setOut['kind'] === 'story-run') {
        return typeof setOut['runId'] === 'string' ? (setOut as unknown as SetOutResult) : null;
    }
    if (setOut['kind'] === 'join-run') {
        const dungeonId = setOut['dungeonId'];
        return dungeonId === null || typeof dungeonId === 'string' ? (setOut as unknown as SetOutResult) : null;
    }
    return typeof setOut['id'] === 'string' ? (setOut as unknown as SetOutResult) : null;
}
