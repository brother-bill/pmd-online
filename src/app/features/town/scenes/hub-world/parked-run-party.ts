import type { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import type { PartyRejoinService } from '../../../multiplayer/services/party-rejoin.service';

/** Sorts after every run id (a uuid, or `legacy-<seed>`). */
const LAST_ID = '~';

/**
 * One run, one id, when several members take the same parked run up again
 * from their own expedition boards (doc 105 §7).
 *
 * A member on a fresh page goes with whoever resumes first. A member still on
 * the page they left the run on is never pulled back into it
 * (`DungeonRunService.leftThisSession`): they press Resume themselves. That
 * used to start a second run on the same seed, with an id, a job plan, a
 * shortcut rank and floor contents of its own. Votes are named by the run's
 * id, so none reached the other member. So a resume asks first:
 *
 * - `alreadyIn`, as the run starts here: is a teammate in it? Then we follow
 *   them, as a reload does.
 * - `overtaken`, before the run is announced: a teammate announced it while
 *   ours was being put together. Ours is not announced.
 * - `announcedFirst`, once it is out: theirs, if we were overtaken, or if the
 *   two announcements crossed and theirs has the lower id
 *   (`PartyRejoinService.partyInRun`).
 *
 * Each answers the run to follow, or null to go on with our own.
 */
export class ParkedRunParty {
    /** A teammate's start of the run we are putting together: the lowest id of them, if there are more. */
    private heard: RunStartPayload | null = null;

    constructor(
        private readonly rejoin: Pick<PartyRejoinService, 'partyInRun'>,
        private readonly run: Pick<DungeonRunService, 'describeForParty' | 'runInstanceId'>,
    ) {}

    /** A teammate's run start, while a run of ours is on its way into the dungeon. */
    hear(start: RunStartPayload): void {
        if (!this.isOurs(start)) return;
        if (this.overtaken() && (start.runId ?? LAST_ID) >= (this.heard?.runId ?? LAST_ID)) return;
        this.heard = start;
    }

    async alreadyIn(): Promise<RunStartPayload | null> {
        this.heard = null;
        const own = this.run.describeForParty(1);
        return own && this.rejoin.partyInRun(own);
    }

    overtaken(): boolean {
        return this.heard !== null && this.isOurs(this.heard);
    }

    async announcedFirst(): Promise<RunStartPayload | null> {
        const own = this.run.describeForParty(1);
        if (!own) return null;
        const theirs = this.overtaken() ? this.heard : null;
        // Asked again when overtaken too: they may be floors further by now.
        return (await this.rejoin.partyInRun(own, theirs ? LAST_ID : this.run.runInstanceId())) ?? theirs;
    }

    /** The same run: seeds are drawn per run, so one dungeon and one seed is one expedition. */
    private isOurs(start: RunStartPayload): boolean {
        const own = this.run.describeForParty(1);
        return own !== null && own.dungeonId === start.dungeonId && own.runSeed === start.runSeed;
    }
}
