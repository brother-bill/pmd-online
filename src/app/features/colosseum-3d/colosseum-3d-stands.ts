import type { CrowdPlan } from '../../core/scenes/colosseum/colosseum-crowd-plan';

/**
 * Which crowd the 3D stands hold, frame by frame: the 2D crowd's plan
 * (`Colosseum3dSource.crowd`), built once per plan key and emptied on a new
 * pit.
 *
 * Owner 2026-10-30: "all the arena spectators disappeared at some point".
 * They did, from bout 3 to the Final. The run's pit grows at bouts 3, 4 and
 * 5 (`BALANCE.colosseum.pits`), and the 2D crowd re-seats for a new pit in
 * the same tick the layout changes (`ColosseumScene.buildArena`). So the
 * first 3D frame on the new pit already saw the NEW plan, and marked it
 * built while it emptied the stands. Nothing was built until the plan's key
 * changed again, at the Final (the same pit as bout 5, a new bout). Here a
 * new pit forgets what was built, so whatever plan the source holds for it
 * is built, whenever it arrives.
 */
export class Colosseum3dStands {
    private pit = '';
    private built = '';

    /**
     * This frame's pit and the source's plan (null: the stands are not
     * seated for this pit yet). `clear`: empty the stands (a new pit).
     * `build`: build this plan, which is now the current one.
     */
    frame(pit: { w: number; h: number }, plan: CrowdPlan | null): { clear: boolean; build: CrowdPlan | null } {
        const key = `${pit.w}x${pit.h}`;
        const clear = key !== this.pit && this.pit !== '';
        if (key !== this.pit) {
            this.pit = key;
            this.built = '';
        }
        if (!plan || plan.key === this.built) return { clear, build: null };
        this.built = plan.key;
        return { clear, build: plan };
    }

    /** Whether a build of `key` that has just finished loading is still the one wanted. */
    current(key: string): boolean {
        return key === this.built;
    }

    /** The plan key the stands hold (or are loading); '' for none. */
    get key(): string {
        return this.built;
    }
}
