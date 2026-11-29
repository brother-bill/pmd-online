import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import type { GridPosition } from '../../../shared/types/grid';
import type { TipFocus } from '../lib/tutorial/tutorial-coach';
import { endStaging, floorStagingHost, newStagingState, playStagingDirection, returnFromStaging } from './floor-staging';
import type { CutsceneBody, FloorStage, KeeperStagingDirection, StagingHost } from './floor-staging';

/**
 * The Tiny Woods coach's tips, staged (the cutscene staging audit's row 7,
 * `act1.tutorial`). Before a tip's box the Partner, on stage as the
 * tutorial ally, turns to the tip's subject (`tipFocus`) and gives its
 * glyph while the camera eases onto the subject; once the box closes the
 * camera eases back onto the leader and follows it again.
 *
 * Everything plays through the floor encounters' executor
 * (`floor-staging.ts`), with the subject in the `keeper` slot: every beat
 * is bounded at `cutsceneBeatDeadlineMs`, nothing walks (the floor is
 * live), and under Reduce motion both camera moves are cuts. With no local
 * Partner (a party run) the scene builds none of this and the tip plays
 * as a bare box, as it always did.
 */

/** A spot on the floor as a staged body: it can be looked at and panned to, and nothing else. */
export function spotBody(tile: GridPosition): CutsceneBody {
    const at = { x: tileToWorld(tile.x), y: tileToWorld(tile.y) };
    return {
        target: () => at,
        facing: () => 'down',
        face: () => undefined,
        walkTo: async () => undefined,
        playOnce: async () => undefined,
        preloadAnimations: async () => undefined,
    };
}

/**
 * A tip's directions before its box, in the order they play. Each inner
 * list plays at once: the Partner turns first, then gives its glyph while
 * the camera eases. A leader-subject tip does not pan: the camera is on the
 * leader already.
 */
export function tutorialTipDirections(focus: TipFocus): readonly (readonly KeeperStagingDirection[])[] {
    const after: KeeperStagingDirection[] = [];
    if (focus.glyph) after.push({ emote: 'partner', glyph: focus.glyph });
    if (focus.subject !== 'leader') after.push({ pan: 'keeper' });
    const steps: KeeperStagingDirection[][] = [[{ face: 'partner', to: 'keeper' }]];
    if (after.length) steps.push(after);
    return steps;
}

/**
 * One tip's staging: `before` the box, `after` it, and `release` for a tip
 * that ends early. Each stops once `live` goes false, so a visit that ended
 * (a skip, a shutdown, a rebuilt floor) is never staged on; its camera is
 * the next floor's, or no one's.
 */
export class TutorialTipStaging {
    private readonly host: StagingHost;
    private readonly state = newStagingState();

    /**
     * @param subject the tip's subject as a body: the leader's own, or a
     *   `spotBody` on its tile. The ease back ends on the stage's
     *   `followCenter`, where the follow will hold the leader.
     */
    constructor(
        stage: FloorStage,
        subject: () => CutsceneBody | null,
    ) {
        this.host = floorStagingHost(stage, { body: subject, origin: { x: 0, y: 0 }, displayOnly: false });
    }

    /** Turn, glyph and pan, each bounded; stops between steps once `live` goes false. */
    async before(focus: TipFocus, live: () => boolean): Promise<void> {
        for (const step of tutorialTipDirections(focus)) {
            if (!live()) return;
            await Promise.all(step.map(entry => playStagingDirection(this.host, entry, this.state)));
        }
    }

    /**
     * The camera back on the leader: eased (bounded) onto where the follow
     * will hold it, then the follow (`returnFromStaging`), or a cut under
     * Reduce motion.
     */
    async after(live: () => boolean): Promise<void> {
        if (!live()) return;
        await returnFromStaging(this.host, this.state, live);
    }

    /** The follow back at once (a no-op when nothing panned or it is already back). */
    release(): void {
        endStaging(this.host, this.state);
    }
}
