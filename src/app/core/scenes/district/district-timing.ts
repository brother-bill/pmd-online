/**
 * User Timing marks for a town map's entry: `pmd:<scene>:create` when its
 * `onCreate` starts, `pmd:<scene>:ready` when the map is built and only its
 * lighting is left to wait for, and `pmd:<scene>:reveal` when the camera
 * fades in. create → reveal is the map's time-to-reveal, which a probe reads with
 * `performance.getEntriesByName` (the hub-reveal PR measured it this way).
 * A mark is a few bytes in the browser's timeline; nothing reads them in play.
 */
export function markDistrictStage(sceneKey: string, stage: 'create' | 'ready' | 'reveal'): void {
    try {
        performance.mark(`pmd:${sceneKey}:${stage}`);
    } catch {
        // No User Timing (an old runtime or a stubbed `performance`): nothing to mark.
    }
}
